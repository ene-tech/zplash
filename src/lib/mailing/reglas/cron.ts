import "server-only";

import { and, eq, gte, isNotNull, lt, lte } from "drizzle-orm";
import { getDb } from "@/db";
import { clientes, ingresos, precios, reglasCorreo, suscripcionesOneclick, ventas } from "@/db/schema";
import { clienteFromRow } from "@/lib/dataAccess/clientes";
import { preciosFromRows } from "@/lib/dataAccess/precios";
import {
  listarDisparosProgramadosCorreoVencidos,
  listarReglasCorreoActivas,
  marcarDisparoReglaCorreo,
  obtenerPlantillaCorreo,
  registrarDisparoReglaCorreo,
  reglaCorreoFromRow,
} from "@/lib/dataAccess/mail";
import { calcularOfertasPlanDeCliente } from "@/lib/dataAccess/ofertasPlan";
import { ofertaConCupon } from "@/lib/helpers/ofertasPlan";
import { buscarCuponDescuentoPlan } from "@/lib/pagos/cuponPlan";
import { montoDescuento, periodoPlan, planVigente, precioRenovacionATiempo, uid } from "@/lib/helpers";
import { buscarCliente, construirVariables, ejecutarAccionReglaCorreo, MS_POR_DIA } from "./motor";
import type { ReglaCorreo } from "@/types";

// Cuánto atrás se sigue considerando "recién vencido" para tipoEvento
// "plan_vencido" (contado desde el punto de corte de cada regla, ver
// condicionDiasDespuesVencimiento más abajo) — sin este tope, un cliente
// vencido hace meses (que nunca renovó) recibiría el aviso cada vez que el
// cron corre y encuentra la regla sin un disparo previo... salvo que ya
// tiene uno, porque el origenId incluye el vencimiento exacto (ver más
// abajo) y no cambia. El tope real contra reenvíos es ese origenId; esta
// ventana es solo para no barrer la tabla completa de clientes vencidos
// históricos cada vez que se activa una regla nueva (o una con delay alto,
// ej. condicionDiasDespuesVencimiento=3, el día que el cron no corrió).
const DIAS_VENTANA_PLAN_VENCIDO = 3;

/**
 * Patentes con cobro automático: a esos clientes nunca se les manda el aviso
 * "tu plan vence" (correo ni WhatsApp) — se les renueva solo y el aviso los
 * confunde. Sin mirar el origen: la tarjeta se inscribe por patente (Mi
 * Cuenta → "Mis tarjetas"), un cliente LOCAL también puede tenerla.
 *
 * Cuenta LOS DOS cobros automáticos, no solo el propio: al cliente que sigue
 * en WooCommerce (renovacionAutoWooDesde) también se le renueva solo. Mirar
 * únicamente suscripcionesOneclick era inofensivo mientras el staging site
 * lock tenía a WooCommerce sin cobrar (ago-2026), pero desde que se destrabó
 * vuelve a renovar de verdad.
 *
 * `soloOneclick` para el plan YA vencido: si WooCommerce no logró cobrar, nadie
 * más se lo dice al cliente (los avisos de rechazo leen cobros_oneclick).
 */
export async function patentesConAutopago(soloOneclick = false): Promise<Set<string>> {
  const db = getDb();
  const [conOneclick, conWoo] = await Promise.all([
    // Una tarjeta guardada solo para compras no renueva nada (ver soloCompras):
    // a ese cliente sí hay que avisarle que su plan vence.
    db
      .select({ patente: suscripcionesOneclick.patente })
      .from(suscripcionesOneclick)
      .where(and(eq(suscripcionesOneclick.estado, "activa"), eq(suscripcionesOneclick.soloCompras, false))),
    soloOneclick ? [] : db.select({ patente: clientes.patente }).from(clientes).where(isNotNull(clientes.renovacionAutoWooDesde)),
  ]);
  return new Set([...conOneclick, ...conWoo].map((r) => r.patente).filter((p): p is string => !!p));
}

/**
 * Llamado por el cron diario (/api/correo/reglas/evaluar): evalúa reglas
 * "plan_proximo_vencer" (mismo query que procesarPendientesYVencimientos de
 * WhatsApp, ver @/lib/whatsapp/reglas/cron) y "plan_vencido" (nuevo: sin
 * equivalente en WhatsApp hoy). Sin cola de "pendientes programados" con
 * delay — a diferencia del cron de WhatsApp, la v1 de correo solo dispara
 * inmediato (delayDias=0 en venta_creada/cobro_fallido, ver disparadores.ts).
 */
// Disparos "venta_creada" con delayDias > 0 cuya fecha ya llegó. Solo los
// corre este cron diario, así que no hay dos procesos peleando el mismo.
async function procesarDisparosProgramadosCorreo(): Promise<{ procesados: number; errores: number }> {
  let procesados = 0;
  let errores = 0;
  const db = getDb();
  for (const disparo of await listarDisparosProgramadosCorreoVencidos(new Date().toISOString())) {
    try {
      const [reglaRow] = await db.select().from(reglasCorreo).where(eq(reglasCorreo.id, disparo.reglaId)).limit(1);
      const cliente = disparo.clienteId ? await buscarCliente(disparo.clienteId) : null;
      if (!reglaRow || !cliente) {
        await marcarDisparoReglaCorreo(disparo.id, { estado: "error", error: "regla o cliente no existe" });
        errores++;
        continue;
      }
      const regla = reglaCorreoFromRow(reglaRow);
      if (!regla.activa) {
        await marcarDisparoReglaCorreo(disparo.id, { estado: "error", error: "regla apagada antes del envío" });
        continue;
      }
      const [venta] =
        disparo.origenTipo === "venta" ? await db.select({ precio: ventas.precio }).from(ventas).where(eq(ventas.id, disparo.origenId)).limit(1) : [];
      await ejecutarAccionReglaCorreo(regla, disparo.id, cliente, construirVariables({ cliente, monto: venta?.precio }));
      procesados++;
    } catch (error) {
      console.error("Error procesando disparo programado de correo", disparo.id, error);
      await marcarDisparoReglaCorreo(disparo.id, { estado: "error", error: "excepción" }).catch(() => {});
      errores++;
    }
  }
  return { procesados, errores };
}

export async function procesarVencimientosCorreo(): Promise<{ procesados: number; errores: number }> {
  let { procesados, errores } = await procesarDisparosProgramadosCorreo();
  const ahoraISO = new Date().toISOString();
  const db = getDb();

  const [conAutopago, conOneclick] = await Promise.all([patentesConAutopago(), patentesConAutopago(true)]);

  // Una sola lectura para toda la corrida: los precios son una tabla de ~5
  // filas y no cambian entre cliente y cliente (ver {{precioX5}} más abajo).
  const preciosVigentes = preciosFromRows(await db.select().from(precios));

  async function dispararParaClientes(
    regla: ReglaCorreo,
    rows: (typeof clientes.$inferSelect)[],
    // Precio de la promoción que se anuncia en el correo, calculado para ESE
    // cliente puntual (depende de sus días vencido / pasadas, no es un valor
    // fijo por regla) y expuesto a la plantilla como {{precioReactivacion}} o
    // {{precioRenovacion}} según `campo`. `undefined` = ningún tramo le calza:
    // con `obligatorio` se salta el cliente ANTES de registrar el disparo, para
    // que el cron de mañana lo vuelva a evaluar en vez de darlo por "ya
    // enviado" (ver precioReactivacionVencido/precioRenovacionLocal en
    // @/lib/helpers/precios).
    promo?: {
      calcular: (row: typeof clientes.$inferSelect) => Promise<{ precio: number | undefined; pasadas?: number; descuento?: number }>;
      campo: "precioReactivacion" | "precioRenovacion";
      obligatorio: boolean;
    }
  ) {
    for (const row of rows) {
      // planVigente y no `row.plan` a secas: al cliente que viene del ilimitado
      // viejo la renovación le deja `plan` en "Plan X5" pero le conserva el mes
      // sin tope que ya había pagado (ver ilimitadoHastaAlRenovar), así que la
      // columna dice X5 mientras el plan que de verdad está usando es el
      // ilimitado. Filtrar por la columna dejaba fuera justo a esa gente, que
      // es a la que hay que avisarle que su plan se termina.
      if (
        regla.condicionPlanes?.length &&
        !regla.condicionPlanes.includes(planVigente({ plan: row.plan ?? undefined, ilimitadoHasta: row.ilimitadoHasta ?? undefined }))
      )
        continue;
      // Cliente con cobro automático: el aviso de vencimiento es ruido (ver
      // patentesConAutopago). Siempre, sin importar el flag viejo
      // condicionSoloSinAutopago de la regla. Con el plan ya vencido también,
      // si la tarjeta es de Oneclick: su cobro se está reintentando y tiene sus
      // propios avisos (ver procesarCobrosRechazados en
      // @/lib/whatsapp/reglas/cron); invitarlo a pagar por otro lado lo hacía
      // pagar dos veces.
      const seRenuevaSolo = regla.tipoEvento === "plan_vencido" ? conOneclick : conAutopago;
      if (row.patente && seRenuevaSolo.has(row.patente)) continue;

      // Mínimo y máximo de pasadas del ciclo EN CURSO (ver condicionPasadasMin
      // y condicionPasadasMax en @/db/schema/mailReglas). Se cuenta acá y no
      // en el bloque `promo` de más abajo porque aquel usa otro contador
      // —visitasUltimoPeriodoVencido, el del período que ya se venció— y solo
      // corre para "plan_vencido". El máximo rige acá solo para
      // "plan_proximo_vencer": es lo que permite el aviso a mitad de ciclo al
      // que casi no usa el plan (medido sep-2026: con 2 pasadas o menos, 6 de
      // cada 10 no renuevan). Para "plan_vencido" lo aplica el bloque `promo`.
      //
      // Va antes de registrarDisparoReglaCorreo, igual que los otros filtros:
      // al cliente que hoy no llega al mínimo no se le anota un disparo, así
      // que mañana, con una pasada más, vuelve a ser elegible.
      //
      // ponytail: una consulta por cliente, como en
      // evaluarReglasCorreoPorTopeIlimitado. Corre una vez al día y solo sobre
      // los que vencen dentro de la ventana (~200); si algún día pesa, se
      // reemplaza por un group by contra `ingresos` para todo el lote.
      const topeCiclo = regla.tipoEvento === "plan_proximo_vencer" ? regla.condicionPasadasMax : null;
      let pasadasCiclo: number | undefined;
      if (regla.condicionPasadasMin != null || topeCiclo != null) {
        const { inicio, fin } = periodoPlan(clienteFromRow(row));
        pasadasCiclo = (
          await db
            .select({ id: ingresos.id })
            .from(ingresos)
            .where(and(eq(ingresos.clienteId, row.id), gte(ingresos.fecha, inicio.toISOString()), lt(ingresos.fecha, fin.toISOString())))
        ).length;
        if (regla.condicionPasadasMin != null && pasadasCiclo < regla.condicionPasadasMin) continue;
        if (topeCiclo != null && pasadasCiclo > topeCiclo) continue;
      }

      let valores: { precio: number | undefined; pasadas?: number; descuento?: number } = { precio: undefined };
      if (promo) {
        // Antes de este `promo` (v1: solo plan_vencido), nada en este loop
        // podía lanzar antes de registrar el disparo. calcularOfertasPlanDeCliente
        // hace 4 consultas por cliente — un error transitorio de un cliente no
        // puede tumbar el resto del loop (ni, más grave, el bloque plan_vencido
        // completo que corre después en la misma llamada del cron).
        try {
          valores = await promo.calcular(row);
        } catch (error) {
          console.error("Error calculando precio de promoción para regla de correo de vencimiento", regla.id, row.id, error);
          errores++;
          continue;
        }
        if (valores.precio === undefined && promo.obligatorio) continue;
        // Tope de pasadas de la regla (ver condicionPasadasMax en
        // @/db/schema/mailReglas). Va antes de registrarDisparoReglaCorreo,
        // igual que el `obligatorio` de arriba: al cliente que no pasa el
        // filtro no se le anota un disparo, asi que si mañana la regla cambia
        // de tope vuelve a ser elegible en vez de quedar marcado como "ya
        // enviado".
        if (regla.condicionPasadasMax != null && (valores.pasadas ?? 0) > regla.condicionPasadasMax) continue;
      }

      // origenId incluye el vencimiento exacto: si el cliente renueva y su
      // vencimiento cambia, vuelve a ser elegible para esta misma regla en el
      // ciclo nuevo en vez de quedar bloqueado para siempre por el histórico
      // (mismo mecanismo que plan_proximo_vencer de WhatsApp).
      const disparo = await registrarDisparoReglaCorreo({
        id: uid(),
        reglaId: regla.id,
        origenTipo: "cliente",
        origenId: `${row.id}:${row.vencimiento}`,
        clienteId: row.id,
        patente: row.patente ?? undefined,
        estado: "programado",
        enviarEn: ahoraISO,
      });
      if (!disparo) continue; // ya se disparó esta regla para este ciclo de vencimiento

      try {
        const cliente = clienteFromRow(row);
        // {{montoDescuento}} = la plata del cupón que la patente tiene
        // disponible; {{montoAPagar}} = lo que queda por pagar con ese cupón ya
        // restado, o sea el mismo número de {{precioReactivacion}} con el
        // nombre que ya usan las plantillas de WhatsApp (ver
        // construirVariables en @/lib/whatsapp/reglas/motor).
        //
        // SOLO en la reactivación: calcularPrecioRenovacion no pasa por
        // ofertaConCupon, así que en "plan_proximo_vencer" el precio va sin el
        // cupón restado —anuncia más de lo que Mi Cuenta muestra y Webpay
        // cobra— y llamar a eso "monto a pagar" sería mentira. Ahí las dos
        // variables quedan vacías a propósito.
        const variables = construirVariables({
          cliente,
          // {{precioX5}}: lo que le cuesta HOY contratar el plan que sí se
          // vende, con su precio heredado aplicado (ver precioRenovacionATiempo,
          // que además traduce "Plan Ilimitado Mensual" a Plan X5 vía
          // planVendible). Va a todas las reglas de vencimiento, no solo a la
          // del fin del ilimitado: es el mismo número que le mostraría Mi
          // Cuenta, así que ninguna plantilla puede anunciar uno distinto.
          precioX5: precioRenovacionATiempo(preciosVigentes, cliente.plan || "", cliente),
          // {{pasadas}} del ciclo en curso, cuando la regla las contó (tiene
          // mínimo o máximo): es lo que deja decir "llevas N pasadas" en el
          // aviso de bajo uso. En "plan_vencido" el `promo` de abajo lo pisa
          // con las del último período pagado.
          ...(pasadasCiclo !== undefined ? { pasadas: pasadasCiclo } : {}),
          ...(promo
            ? {
                [promo.campo]: valores.precio,
                // Condicional y no `pasadas: valores.pasadas` a secas: la promo
                // de "plan_proximo_vencer" (calcularPrecioRenovacion) devuelve
                // solo `precio`, así que un `undefined` acá le pisaba al aviso
                // de bajo uso las pasadas del ciclo que se acaban de contar
                // arriba y {{pasadas}} salía en blanco (ver construirVariables,
                // que undefined lo renderiza como "").
                ...(valores.pasadas !== undefined ? { pasadas: valores.pasadas } : {}),
                ...(promo.campo === "precioReactivacion" ? { montoDescuento: valores.descuento, montoAPagar: valores.precio } : {}),
              }
            : {}),
        });
        await ejecutarAccionReglaCorreo(regla, disparo.id, cliente, variables);
        procesados++;
      } catch (error) {
        console.error("Error disparando regla de correo de vencimiento", regla.id, row.id, error);
        errores++;
      }
    }
  }

  let reglasPorVencer: ReglaCorreo[] = [];
  try {
    reglasPorVencer = await listarReglasCorreoActivas("plan_proximo_vencer");
  } catch (error) {
    console.error("Error cargando reglas de correo (plan_proximo_vencer)", error);
  }
  if (reglasPorVencer.length) {
    // Precio de renovación anticipada preferencial del cliente por el canal
    // WEB (el correo enlaza a Mi Cuenta, ver el botón "Ir a Mi Cuenta" en
    // @/lib/mailing/plantillaBase): es la invitación a renovar online antes de
    // que se le venza el plan, así que un tramo marcado "Solo Local" no se
    // anuncia acá. `undefined` cuando no hay promoción real que ofrecer —
    // porque ningún tramo le calza (típicamente viene mucho) o porque el
    // precio no le ahorra nada contra el normal — y con
    // condicionSoloConPromoRenovacion ese cliente no recibe el correo.
    const calcularPrecioRenovacion = async (row: typeof clientes.$inferSelect): Promise<{ precio: number | undefined }> => {
      const oferta = (await calcularOfertasPlanDeCliente(clienteFromRow(row))).renovacionAnticipada;
      // tramoVigente, no solo ahorro>0: sin él, un plan sin ningún tramo de
      // renovación anticipada configurado para el canal Web cae al precio
      // preferencial general (Precios[plan].promo, ver precioRenovacionLocal)
      // y eso cuenta como "promoción real" para cualquier cliente — la regla
      // "solo con promoción vigente" no excluiría a nadie, y si ese precio
      // legado quedó en $0 el correo saldría anunciando una renovación gratis.
      return { precio: oferta && oferta.tramoVigente && oferta.ahorro > 0 ? oferta.pPromo : undefined };
    };

    for (const regla of reglasPorVencer) {
      const dias = regla.condicionDiasAntesVencimiento ?? 0;
      const hastaISO = new Date(Date.now() + dias * MS_POR_DIA).toISOString();
      const rows = await db
        .select()
        .from(clientes)
        .where(and(isNotNull(clientes.vencimiento), gte(clientes.vencimiento, ahoraISO), lte(clientes.vencimiento, hastaISO)));
      // Calcular la promoción cuesta cuatro consultas POR CLIENTE
      // (calcularOfertasPlanDeCliente), así que solo se hace cuando la regla
      // de verdad la usa: porque filtra por ella o porque su plantilla
      // menciona la variable. Un recordatorio de vencimiento común y
      // corriente sigue costando lo mismo que antes.
      const plantilla = await obtenerPlantillaCorreo(regla.plantillaCorreoId);
      const usaVariable = !!plantilla && `${plantilla.asunto} ${plantilla.cuerpo}`.includes("{{precioRenovacion}}");
      const necesitaPromo = usaVariable || !!regla.condicionSoloConPromoRenovacion;
      await dispararParaClientes(
        regla,
        rows,
        necesitaPromo
          ? { calcular: calcularPrecioRenovacion, campo: "precioRenovacion", obligatorio: !!regla.condicionSoloConPromoRenovacion }
          : undefined
      );
    }
  }

  let reglasVencidos: ReglaCorreo[] = [];
  try {
    reglasVencidos = await listarReglasCorreoActivas("plan_vencido");
  } catch (error) {
    console.error("Error cargando reglas de correo (plan_vencido)", error);
  }
  if (reglasVencidos.length) {
    // Mismo cálculo que usa Operador/Mi Cuenta (oferta.reactivacion) — ver
    // calcularOfertasPlanDeCliente, que ya trae ventas/ingresos/config/precios
    // de este cliente puntual, un solo lugar para no duplicar esa lógica acá.
    const calcularPrecioReactivacion = async (
      row: typeof clientes.$inferSelect
    ): Promise<{ precio: number | undefined; pasadas?: number; descuento?: number }> => {
      // Con el cupón de descuento de la patente ya restado, igual que Mi
      // Cuenta (ver ofertaConCupon): el correo tiene que anunciar el mismo
      // número que después cobra Webpay/Oneclick. Solo para mostrar — esta
      // oferta no alimenta ningún camino de cobro.
      const sinCupon = await calcularOfertasPlanDeCliente(clienteFromRow(row));
      const cupon = row.patente ? await buscarCuponDescuentoPlan(row.patente) : undefined;
      // El tramo de reactivación si le calza uno; si no, pagoVencido, que es el
      // mismo plan esperando que lo paguen (ver calcularOfertasPlan: las dos
      // nunca vienen juntas). Mirando solo `reactivacion`, con la config sin
      // tramos cargados esto devolvía undefined para todo el mundo y el
      // `obligatorio` de abajo se saltaba a TODOS los clientes: la regla de
      // plan vencido dejaba de mandar un solo correo, en silencio. Pasó el
      // 9-sep-2026 al vaciar tramosReactivacionVencido. Además es lo que Mi
      // Cuenta le muestra a ese cliente, así que el correo anuncia el mismo
      // número que ve al entrar.
      const conCupon = ofertaConCupon(sinCupon, cupon);
      const oferta = conCupon.reactivacion ?? conCupon.pagoVencido;
      const base = sinCupon.reactivacion ?? sinCupon.pagoVencido;
      // {{pasadas}} = las veces que alcanzó a pasar en el período que pagó, el
      // mismo número con que el tramo le eligió el precio. Va tal cual, sin
      // topar: es el dato con que el correo argumenta, y mostrarle un número
      // distinto del que realmente pasó le resta credibilidad al mensaje. Es
      // además el mismo valor contra el que filtra condicionPasadasMax.
      // El descuento se mide contra el precio de reactivación SIN cupón: para
      // un cupón de porcentaje "cuánta plata tiene disponible" no es su
      // `valor`, depende de esa base (ver montoDescuento en
      // @/lib/helpers/cupones). Topado a esa base igual que precioConCupon
      // topa el precio en $0: si no, un cupón más grande que el plan anuncia
      // "$25.000 de descuento, a pagar $0" e inventa un precio de lista que no
      // existe.
      return {
        precio: oferta?.precio,
        pasadas: oferta?.visitas,
        descuento: cupon && base ? Math.min(base.precio, montoDescuento(cupon, base.precio)) : undefined,
      };
    };

    // Query por regla (no una sola para todas) porque cada una puede tener su
    // propio condicionDiasDespuesVencimiento — ej. una regla a los 0 días
    // (recordatorio inmediato) y otra a los 3 días (para darle tiempo a un
    // reintento de cobro automático antes de avisar) — así que la ventana
    // [desde, hasta) se corre hacia atrás según ese delay.
    for (const regla of reglasVencidos) {
      const diasDespues = regla.condicionDiasDespuesVencimiento ?? 0;
      const hastaISO = new Date(Date.now() - diasDespues * MS_POR_DIA).toISOString();
      const desdeISO = new Date(Date.now() - (diasDespues + DIAS_VENTANA_PLAN_VENCIDO) * MS_POR_DIA).toISOString();
      const rows = await db
        .select()
        .from(clientes)
        .where(and(isNotNull(clientes.vencimiento), gte(clientes.vencimiento, desdeISO), lt(clientes.vencimiento, hastaISO)));
      await dispararParaClientes(regla, rows, {
        calcular: calcularPrecioReactivacion,
        campo: "precioReactivacion",
        // Sin tramo de reactivación que le calce no hay nada que ofrecerle:
        // esta promoción no tiene precio de respaldo, así que el correo no
        // sale (a diferencia de la renovación anticipada, que es opt-in por
        // regla vía condicionSoloConPromoRenovacion).
        obligatorio: true,
      });
    }
  }

  return { procesados, errores };
}
