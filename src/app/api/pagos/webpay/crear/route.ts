import { NextRequest, NextResponse } from "next/server";
import { and, eq, gte, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { cupones, ingresos, pagosWebpay, pagosWebpayItems, precios, servicios } from "@/db/schema";
import {
  PLANES,
  IDS_PROMOS_LAVADOS,
  PROMOS_LAVADOS,
  UPGRADE_DESCUENTO_KEY,
  UPGRADE_PACK_KEY,
  esIdPromoLavados,
  isValidPatente,
  isValidTelefono,
  LAVADO_EXTRA_PLAN_TIPO,
  MENSAJE_PAGO_NON_GRATO,
  normPlate,
  precioLavadoUnicoWeb,
  precioPromoLavados,
  precioRenovacionCliente,
  precioConCupon,
  precioServicio,
  precioZonaAspirado,
  type IdPromoLavados,
} from "@/lib/helpers";
import { buscarClientePorPatente } from "@/lib/dataAccess/clientes";
import { ingresoFromRow } from "@/lib/dataAccess/ingresos";
import { LOTE_LAVADO_ADICIONAL, ofertaLavadoAdicional } from "@/lib/helpers/lavadoAdicional";
import { leerSesionCliente } from "@/lib/auth/clienteSession";
import { calcularOfertasPlanDeCliente } from "@/lib/dataAccess/ofertasPlan";
import { getConfig } from "@/lib/dataAccess/config";
import { resolverLinkSms } from "@/lib/linkSms";
import { buscarCuponDescuentoLavado, buscarCuponDescuentoPlan } from "@/lib/pagos";
import { resolverDocumento, type DatosDocumento } from "@/lib/pagos/documentoCompra";
import { esPatenteDeLaSesion, telefonoDeCompra } from "@/lib/pagos/telefonoCompra";
import { clienteIp, rateLimited } from "@/lib/rateLimit";
import { guardarAtribucionPendiente } from "@/lib/atribucion/guardar";
import { webpayTransaction } from "@/lib/transbank";

export const runtime = "nodejs";

const LIMITE_REQUESTS = 10;
const VENTANA_MS = 5 * 60 * 1000;
const MAX_ITEMS = 20;

// El plan solo se vende por Oneclick (renovación automática): contratarlo de
// primera y las promociones de Mi Cuenta (renovación anticipada, reactivación,
// upgrade) se cobran contra la tarjeta inscrita —cobrarOfertaOneclick, o el
// primer cobro de /api/pagos/oneclick/inscripcion/retorno— y ya no pasan por
// acá. La ÚNICA excepción es "renovacion": la tarjeta de plan vencido de Mi
// Cuenta (ver OfertaPlan.pagoVencido), que es el plan de siempre esperando
// que lo paguen, sin promoción ni tarjeta inscrita de por medio.
// "upgrade_pack" es el upgrade a Promo 4 Lavados de Mi Cuenta (ver
// OfertaPlan.upgradePack) y "upgrade_descuento" el del lavado pagado con cupón
// (ver OfertaPlan.upgradeDescuento): tickets, no plan, así que van por acá
// como los packs.
// "lavado_adicional" es el lavado aparte del que ya usó los de su plan (ver
// ofertaLavadoAdicional): solo con sesión de Mi Cuenta y para una patente suya.
type TipoPago = "renovacion" | "servicio" | "lavado_unico" | "aspirado" | "upgrade_pack" | "upgrade_descuento" | "lavado_adicional" | IdPromoLavados;
const TIPOS_VALIDOS = new Set<TipoPago>([
  "renovacion",
  "servicio",
  "lavado_unico",
  "aspirado",
  "upgrade_pack",
  "upgrade_descuento",
  "lavado_adicional",
  ...IDS_PROMOS_LAVADOS,
]);
const TIPOS_PLAN = new Set<TipoPago>(["renovacion"]);

function generarBuyOrder(): string {
  // "wp" + timestamp en base36: siempre corto, cabe en el límite de 26
  // caracteres que exige Transbank para buy_order.
  return "wp" + Date.now().toString(36) + Math.floor(Math.random() * 36).toString(36);
}

interface BodyItem {
  tipo?: string;
  servicioId?: string;
  tipoDocumento?: string;
  razonSocial?: string;
  rut?: string;
  direccion?: string;
  giro?: string;
  email?: string;
}

interface ItemResuelto extends DatosDocumento {
  tipo: TipoPago;
  servicioId: string | null;
  nombre: string;
  monto: number;
  // Se llena solo en el único ítem (plan o lavado único) al que se le aplicó
  // el cupón de la patente — viaja hasta /retorno en pagosWebpayItems.cuponCodigo.
  cuponCodigo?: string;
}

export async function POST(request: NextRequest) {
  try {
    if (await rateLimited(`pagos-crear:${clienteIp(request)}`, LIMITE_REQUESTS, VENTANA_MS)) {
      return NextResponse.json({ error: "Demasiados intentos, espera unos minutos" }, { status: 429 });
    }

    let body: { patente?: string; telefono?: string; items?: BodyItem[]; codigoLink?: string };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
    }

    const patente = normPlate(body.patente);
    if (!isValidPatente(patente)) {
      return NextResponse.json({ error: "Patente inválida" }, { status: 400 });
    }

    // Desde el link personal de un SMS (/v/[codigo]): el código identifica la
    // patente igual que una sesión de Mi Cuenta, solo para esta compra. Deja
    // aplicar su descuento al lavado y usar el celular de la ficha sin pedirlo.
    const link = body.codigoLink ? await resolverLinkSms(body.codigoLink) : null;
    const patenteDelLink = link?.patente === patente;

    const { telefono, error: errorTelefono } =
      patenteDelLink && !body.telefono
        ? // El del SMS llegó a ese celular; el de Instagram puede traer uno
          // malo de la ficha: ese no se arrastra (como con sesión, va null).
          { telefono: link.telefono && isValidTelefono(link.telefono) ? link.telefono : null, error: undefined }
        : await telefonoDeCompra(body.telefono, patente);
    if (errorTelefono) {
      return NextResponse.json({ error: errorTelefono }, { status: 400 });
    }

    if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > MAX_ITEMS) {
      return NextResponse.json({ error: "Carrito inválido" }, { status: 400 });
    }

    for (const item of body.items) {
      if (!TIPOS_VALIDOS.has(item.tipo as TipoPago)) {
        return NextResponse.json({ error: "Tipo de pago inválido" }, { status: 400 });
      }
    }
    const cantidadPlanes = body.items.filter((i) => TIPOS_PLAN.has(i.tipo as TipoPago)).length;
    if (cantidadPlanes > 1) {
      return NextResponse.json({ error: "Solo se puede pagar un plan por transacción" }, { status: 400 });
    }
    // El upgrade va una vez por lavado: cada ítem se valida abajo contra las
    // ventas ya guardadas, así que repetido en el carrito pasaría todas las veces.
    if (body.items.filter((i) => i.tipo === "upgrade_pack" || i.tipo === "upgrade_descuento" || i.tipo === "lavado_adicional").length > 1) {
      return NextResponse.json({ error: "Esta promoción se puede comprar una sola vez" }, { status: 400 });
    }
    // Cliente non grato (ver nonGrato en @/db/schema/clientes): no compra nada.
    if ((await buscarClientePorPatente(patente))?.nonGrato) {
      return NextResponse.json({ error: MENSAJE_PAGO_NON_GRATO }, { status: 403 });
    }

    // Se busca al cliente para respetarle su precio heredado al renovar (ver
    // precioPlanCliente) — una patente que no existe es un cliente nuevo, y
    // ahí `null` es la respuesta correcta.
    const hayPlanPublico = body.items.some((i) => i.tipo === "renovacion");
    const clientePlan = hayPlanPublico ? await buscarClientePorPatente(patente) : undefined;
    // Días de gracia para pagar atrasado (ver enPlazoDePagoPlan): dentro de
    // ese plazo un plan ya vencido se cobra como renovación, con el precio de
    // contratación del cliente respetado.
    const configPlan = hayPlanPublico ? await getConfig() : undefined;

    const db = getDb();
    const filasPrecios = await db.select().from(precios);
    const preciosMap = Object.fromEntries(filasPrecios.map((p) => [p.plan, { normal: p.normal, promo: p.promo }]));

    const items: ItemResuelto[] = [];
    for (const item of body.items) {
      const tipo = item.tipo as TipoPago;
      const { doc, error: errorDocumento } = resolverDocumento(item);
      if (errorDocumento) {
        return NextResponse.json({ error: errorDocumento }, { status: 400 });
      }
      if (tipo === "servicio") {
        const [servicio] = await db.select().from(servicios).where(eq(servicios.id, item.servicioId ?? "")).limit(1);
        if (!servicio || !servicio.activo) {
          return NextResponse.json({ error: "Servicio no encontrado" }, { status: 400 });
        }
        items.push({ tipo, servicioId: servicio.id, nombre: servicio.nombre, monto: precioServicio(preciosMap, servicio.id), ...doc });
      } else if (tipo === "lavado_unico") {
        items.push({ tipo, servicioId: null, nombre: "Lavado único", monto: precioLavadoUnicoWeb(preciosMap), ...doc });
      } else if (esIdPromoLavados(tipo)) {
        // Pack de lavados (Promo 2 o 5 Lavados, ver PROMOS_LAVADOS): tickets
        // para esta patente, emitidos en /retorno. $0 = apagado, y no se vende
        // aunque alguien arme el request a mano. El cupón de descuento de la
        // patente no se le resta (ver indiceCupon más abajo): ya es una promoción.
        const monto = precioPromoLavados(preciosMap, tipo);
        if (monto <= 0) {
          return NextResponse.json({ error: "Esta promoción no está disponible" }, { status: 400 });
        }
        items.push({ tipo, servicioId: null, nombre: PROMOS_LAVADOS[tipo].key, monto, ...doc });
      } else if (tipo === "upgrade_pack" || tipo === "upgrade_descuento") {
        // Solo si la patente todavía califica (lavado único reciente, sin plan
        // vigente, sin haberlo completado ya): la elegibilidad Y el precio se
        // recalculan acá contra la base, nunca se confía en la tarjeta que vio
        // el cliente ni en nada que venga en el body. Sin cupón, como los packs.
        const cliente = await buscarClientePorPatente(patente);
        const ofertas = cliente ? await calcularOfertasPlanDeCliente(cliente) : undefined;
        const upgrade = tipo === "upgrade_pack" ? ofertas?.upgradePack : ofertas?.upgradeDescuento;
        if (!upgrade) {
          return NextResponse.json({ error: "Esta promoción ya no está disponible, actualiza la página." }, { status: 400 });
        }
        const nombre = tipo === "upgrade_pack" ? UPGRADE_PACK_KEY : UPGRADE_DESCUENTO_KEY;
        items.push({ tipo, servicioId: null, nombre, monto: upgrade.precio, ...doc });
      } else if (tipo === "lavado_adicional") {
        // Solo el dueño de la patente (sesión de Mi Cuenta) y solo si de verdad
        // ya usó los lavados del plan en este período: se recalcula acá contra
        // la base, nunca con lo que vio la pantalla. Sin cupón, como los packs.
        const cliente = (await esPatenteDeLaSesion(patente)) ? await buscarClientePorPatente(patente) : undefined;
        if (!cliente) {
          return NextResponse.json({ error: "Inicia sesión en Mi Cuenta para comprar un lavado adicional" }, { status: 401 });
        }
        const desde = new Date(Date.now() - 70 * 86400000).toISOString();
        const filasIngresos = await db.select().from(ingresos).where(and(eq(ingresos.clienteId, cliente.id), gte(ingresos.fecha, desde)));
        const adicional = ofertaLavadoAdicional(cliente, filasIngresos.map(ingresoFromRow), preciosMap);
        if (!adicional) {
          return NextResponse.json({ error: "El lavado adicional es para cuando ya usaste los lavados de tu plan en este período." }, { status: 400 });
        }
        // Ya compró uno y no lo ha usado: no se le cobra otro por error.
        const [pendiente] = await db
          .select({ codigo: cupones.codigo })
          .from(cupones)
          .where(
            and(
              eq(cupones.nombreLote, LOTE_LAVADO_ADICIONAL),
              eq(cupones.usado, false),
              sql`${cupones.fechaCaducidad} > now()`,
              sql`${cupones.patentesAutorizadas} @> ${JSON.stringify([patente])}::jsonb`
            )
          )
          .limit(1);
        if (pendiente) {
          return NextResponse.json({ error: "Ya tienes un lavado adicional sin usar para esta patente." }, { status: 400 });
        }
        // Con Boleta el checkout no trae correo: va el de la sesión, para que
        // el ticket salga en Mis tickets (la ficha puede no tener correo).
        const sesion = await leerSesionCliente();
        items.push({ tipo, servicioId: null, nombre: LAVADO_EXTRA_PLAN_TIPO, monto: adicional.precio, ...doc, email: doc.email || sesion?.email || null });
      } else if (tipo === "aspirado") {
        items.push({
          tipo,
          servicioId: null,
          nombre: "Uso Zona Aspirado Autoservicio",
          monto: precioZonaAspirado(preciosMap),
          ...doc,
        });
      } else {
        // "renovacion" usa precioRenovacionCliente, el MISMO cálculo que
        // muestra la tarjeta de plan vencido de Mi Cuenta — acá se recalcula
        // con datos frescos, pero tiene que dar el mismo número que vio el
        // cliente.
        const monto = precioRenovacionCliente(preciosMap, PLANES[0], clientePlan ?? {}, configPlan!.diasGraciaPagoAtrasado);
        items.push({ tipo, servicioId: null, nombre: PLANES[0], monto, ...doc });
      }
    }

    // Cupón de descuento atado a la patente (ver buscarCuponDescuentoPlan): se
    // resta de UN solo ítem — el de plan si lo hay (TIPOS_PLAN + el chequeo de
    // cantidadPlanes garantizan a lo más uno), si no, el primer lavado único.
    // Nunca de más de un ítem ni de servicio/aspirado: es el mismo cupón que
    // descuenta el mesón al pasar por el túnel (ver cuponDescuentoVigente en
    // useOperadorFoundResult), de un solo uso — acá se resta del monto y recién
    // se marca usado en /retorno, cuando Transbank confirma: hasta entonces el
    // cliente todavía puede abandonar el pago (o gastarlo en el local, ver el
    // log de consumirCupon en aplicarPagoAprobado).
    const indicePlan = items.findIndex((i) => TIPOS_PLAN.has(i.tipo));
    let indiceCupon = indicePlan;
    if (indicePlan < 0) {
      // El lavado suelto lleva cupón solo si lo compra el dueño desde Mi
      // Cuenta: esa es la única pantalla que se lo anuncia (ofertaConCupon lo
      // resta de contratacion.lavadoUnico y VehiculoCard muestra ese número).
      // En /pagar el precio se pinta antes de que se tipee la patente y no se
      // vuelve a cotizar (ver PagoUnicoCard), así que restarlo ahí cobraría
      // menos de lo anunciado y le quemaría en un lavado el cupón que existe
      // para venderle el plan.
      // ponytail: el corte es por sesión, no por pantalla. Al cliente con
      // sesión abierta que igual entra por /pagar le va a cobrar el precio con
      // cupón mostrándole el de lista. Si eso molesta, que PagoUnicoCard
      // recotice después de la patente.
      const indiceLavado = items.findIndex((i) => i.tipo === "lavado_unico");
      // El link del SMS anuncia el precio con descuento antes del botón (ver
      // ofertaLinkSms), así que ahí también se resta.
      if (indiceLavado >= 0 && (patenteDelLink || (await esPatenteDeLaSesion(patente)))) indiceCupon = indiceLavado;
    }
    if (indiceCupon >= 0) {
      // El del rellamado es solo para el lavado (ver esCuponSoloLavado): no
      // rebaja el plan, pero si el carro trae también un lavado único, rebaja
      // ese (Mi Cuenta lo anuncia ahí).
      let cupon = indiceCupon === indicePlan ? await buscarCuponDescuentoPlan(patente, db) : await buscarCuponDescuentoLavado(patente, db);
      if (!cupon && indiceCupon === indicePlan) {
        const indiceLavado = items.findIndex((i) => i.tipo === "lavado_unico");
        if (indiceLavado >= 0 && (patenteDelLink || (await esPatenteDeLaSesion(patente)))) {
          cupon = await buscarCuponDescuentoLavado(patente, db);
          if (cupon) indiceCupon = indiceLavado;
        }
      }
      if (cupon) {
        items[indiceCupon].monto = precioConCupon(items[indiceCupon].monto, cupon);
        items[indiceCupon].cuponCodigo = cupon.codigo;
      }
    }

    const montoTotal = items.reduce((sum, i) => sum + i.monto, 0);
    // Separado del chequeo de abajo: NaN/Infinity es un error real de
    // cálculo (500), pero $0 puede ser un precio legítimo (ej. un tramo de
    // promoción configurado a propósito en $0) — Webpay no puede cobrar un
    // monto así, pero no es "se rompió el servidor", así que no corresponde
    // el mismo 500 ni el mismo mensaje.
    if (!Number.isFinite(montoTotal)) {
      return NextResponse.json({ error: "No se pudo calcular el monto a cobrar" }, { status: 500 });
    }
    if (montoTotal <= 0) {
      // Típico de un premio de referidos acumulado (ver acumularPremio): el
      // mesón sí lo canjea dejando el lavado en $0, Webpay no.
      const cubiertoPorCupon = items.some((i) => i.cuponCodigo);
      return NextResponse.json(
        {
          error: cubiertoPorCupon
            ? "Tu descuento cubre el total: úsalo en el local, se aplica solo al pasar por el túnel"
            : "El monto a cobrar debe ser mayor a $0",
        },
        { status: 400 }
      );
    }

    const buyOrder = generarBuyOrder();
    const sessionId = "s" + Date.now();
    const returnUrl = new URL("/api/pagos/webpay/retorno", request.nextUrl.origin).toString();

    await db.insert(pagosWebpay).values({
      buyOrder,
      sessionId,
      patente,
      tipo: items.length === 1 ? items[0].tipo : "carrito",
      servicioId: items.length === 1 ? items[0].servicioId : null,
      monto: montoTotal,
      estado: "iniciada",
      telefono,
    });
    await db.insert(pagosWebpayItems).values(
      items.map((item, i) => ({
        id: `${buyOrder}-${i}`,
        buyOrder,
        tipo: item.tipo,
        servicioId: item.servicioId,
        nombre: item.nombre,
        monto: item.monto,
        tipoDocumento: item.tipoDocumento,
        razonSocial: item.razonSocial,
        rut: item.rut,
        direccion: item.direccion,
        giro: item.giro,
        email: item.email,
        cuponCodigo: item.cuponCodigo ?? null,
      }))
    );

    const respuesta = await webpayTransaction().create(buyOrder, sessionId, montoTotal, returnUrl);
    await db.update(pagosWebpay).set({ token: respuesta.token }).where(eq(pagosWebpay.buyOrder, buyOrder));
    // Antes de devolver la URL: el regreso desde Transbank es un POST cruzado
    // y no trae la cookie. Si la tabla no existe, el pago igual sigue.
    await guardarAtribucionPendiente(request, { buyOrder });
    return NextResponse.json({ url: respuesta.url, token: respuesta.token });
  } catch (error) {
    console.error("Error en /api/pagos/webpay/crear", error);
    return NextResponse.json({ error: "Error de servidor" }, { status: 500 });
  }
}
