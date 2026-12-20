"use client";

import { useRef } from "react";
import { useApp } from "@/context/AppContext";
import { entregarPromoLavados, entregarPromoRecompra2, entregarPromoVip, entregarUpgradeDescuento, entregarUpgradePack, registrarIngreso, registrarIngresoCupon, registrarIngresoDetailing, registrarIngresoLavadoWeb } from "@/lib/logic";
import { LAVADO_EXTRA_PLAN_TIPO, diaCaja, fmtFecha, fmtHora, normPlate, planStatus, MSG_TICKET_YA_PASO_HOY, PROMOS_LAVADOS, PROMO_RECOMPRA_2_KEY, PROMO_VIP_KEY, TICKETS_VIP_PATENTE, SOLO_TUNEL_KEY, patenteYaPasoHoy, TICKETS_UPGRADE_DESCUENTO, TICKETS_UPGRADE_PACK, precioSoloTunel, UPGRADE_DESCUENTO_KEY, UPGRADE_PACK_KEY, ZONA_ASPIRADO_KEY, precioZonaAspirado, marcarDescuentoUsado, patenteAutorizadaParaCupon, restriccionDeUso, precioPromoLavados, uid, uidVenta, ingresoConGarantia, type EstadoReingresoPlan, type IdPromoLavados } from "@/lib/helpers";
import { upgradeYaVendido, upsertEmpresas } from "@/lib/serverActions";
import { conReglaVigente } from "./reglaVigente";
import type { AppData, Cita, Cliente, Cupon, PagoInfo, Venta } from "@/types";
import { ERROR_GUARDADO_INGRESO } from "./useOperadorFoundResult";

// Acciones de "dar ingreso" al vehículo: la garantía/bloqueo de reingreso, el
// check-in de un servicio de Detailing ya vendido, el canje de un lavado
// único ya pagado desde /pagar, y el cobro de un lavado único presencial
// (con o sin cupón de descuento vigente).
export function useIngresoActions(
  c: Cliente,
  clearPlate: () => void,
  setGuardarErr: (msg: string) => void,
  opts: {
    estadoIngreso: EstadoReingresoPlan;
    citaDetailingPendiente: Cita | undefined;
    lavadoWebPendiente: Venta | undefined;
    cuponDescuentoVigente: Cupon | undefined;
    precioLavadoUnicoFinal: number;
    // Solo el descuento de primera vez del bot (ver cuponValeEnSoloTunel).
    cuponSoloTunel: Cupon | undefined;
    precioSoloTunelFinal: number;
    setTicketErr: (msg: string) => void;
  }
) {
  const { data, ui, commit, patchUi, aplicarLocal } = useApp();
  // Toda venta del mesón con cliente pasa por acá: si en el PagoModal se eligió
  // factura para una ficha que no la pedía (sin RUT o con Boleta), la empresa
  // se graba en la ficha en el MISMO commit (clientes va antes que ventas, ver
  // AppContext.commit), así la factura automática de insertVentas la
  // encuentra. El correo solo completa una ficha que no tenía: el del
  // cliente no se cambia por el de facturación.
  const commitConFicha = async (patch: Partial<AppData>, cliente: Cliente, pago: PagoInfo) => {
    const { fichaFactura: f, empresaNueva: e } = pago;
    if (!f && !e) return commit(patch);
    const clientes = f
      ? (patch.clientes ?? data.clientes).map((x) => {
          if (x.id !== cliente.id) return x;
          const { email, ...empresa } = f;
          return { ...x, tipoDocumento: "Factura" as const, ...empresa, ...(email && !x.email && { email }) };
        })
      : patch.clientes;
    const ok = await commit({ ...patch, ...(clientes && { clientes }) });
    // La empresa nueva se registra DESPUÉS y aparte: si fallara dentro del
    // commit, la venta ya grabada se vería como "Sin conexión" y el operador
    // la cobraría de nuevo. Fallar acá no afecta la venta ni la factura (que
    // sale con los datos de la ficha/venta); solo queda sin alta en Empresas.
    if (ok && e) {
      const empresa = {
        id: uid(),
        ...e,
        telefono: cliente.telefono,
        contactoClienteId: cliente.id,
        contactoNombre: cliente.nombre,
        creadoEn: new Date().toISOString(),
        creadoPor: ui.perfilActual?.nombre || "",
      };
      upsertEmpresas([empresa])
        .then((guardada) => {
          if (guardada) aplicarLocal((d) => ({ empresas: [...d.empresas, empresa] }));
          else console.error("No se pudo registrar la empresa nueva (¿ya existía ese RUT?)", e.rut);
        })
        .catch((error) => console.error("No se pudo registrar la empresa nueva", e.rut, error));
    }
    return ok;
  };
  const { estadoIngreso, citaDetailingPendiente, lavadoWebPendiente, cuponDescuentoVigente, precioLavadoUnicoFinal, cuponSoloTunel, precioSoloTunelFinal, setTicketErr } = opts;

  const hacerRegistro = async (esGarantia: boolean, cliente: Cliente) => {
    const patch = registrarIngreso(data, cliente, ui.perfilActual?.nombre, esGarantia);
    const ok = await commit(patch);
    if (!ok) {
      setGuardarErr(ERROR_GUARDADO_INGRESO);
      return;
    }
    clearPlate();
    patchUi({ operResult: null });
  };

  const registrarDetailing = async (cliente: Cliente = c) => {
    if (!citaDetailingPendiente) return;
    const patch = registrarIngresoDetailing(data, cliente, citaDetailingPendiente, ui.perfilActual?.nombre);
    const ok = await commit(patch);
    if (!ok) {
      setGuardarErr(ERROR_GUARDADO_INGRESO);
      return;
    }
    clearPlate();
    patchUi({ operResult: null });
  };

  const registrar = (cliente: Cliente = c) => {
    if (estadoIngreso === "garantia") {
      patchUi({
        modal: {
          type: "confirm",
          mensaje: `Vehiculo ingresó hace menos de 45 minutos. ¿Desea que pase nuevamente por garantía?`,
          confirmLabel: "Sí, ingresar por garantía",
          danger: false,
          onConfirm: () => hacerRegistro(true, cliente),
        },
      });
      return;
    }
    hacerRegistro(false, cliente);
  };

  // Compra un lavado único y da ingreso sin condicionar a plan/garantía —
  // usado tanto desde "Lavado Full Túnel" (plan no vigente) como desde el
  // botón de "comprar de todas formas" cuando el reingreso está bloqueado.
  const cobrarLavadoUnico = (cliente: Cliente = c) => {
    const precio = precioLavadoUnicoFinal;
    const confirmarCobro = async (pago: PagoInfo) => {
      const ahora = new Date().toISOString();
      const patch = registrarIngreso(data, cliente, ui.perfilActual?.nombre);
      const venta: Venta = {
        id: "v" + Date.now(),
        clienteId: cliente.id,
        patente: cliente.patente,
        nombre: cliente.nombre,
        plan: cliente.plan || "",
        precio,
        // Al de plan vigente (extra sin pasadas o reingreso pagado) es otro
        // producto: no le corresponden los mensajes del lavado único.
        tipo: estadoIngreso === "sin_pases" || planStatus(cliente).cls !== "bad" ? LAVADO_EXTRA_PLAN_TIPO : "Lavado único",
        fecha: ahora,
        creadoPor: ui.perfilActual?.nombre || "",
        metodoPago: pago.metodo,
        voucher: pago.voucher,
        ...pago.documento,
        viaCupon: !!cuponDescuentoVigente,
        cuponCodigo: cuponDescuentoVigente?.codigo,
      };
      const ok = await commitConFicha(
        {
          ...patch,
          ventas: [venta, ...data.ventas],
          ...(cuponDescuentoVigente
            ? {
                cupones: data.cupones.map((x) =>
                  x.id === cuponDescuentoVigente.id
                    ? marcarDescuentoUsado(cuponDescuentoVigente, cliente.patente, ui.perfilActual?.nombre, ahora)
                    : x
                ),
              }
            : {}),
        },
        cliente,
        pago
      );
      if (!ok) {
        setGuardarErr(ERROR_GUARDADO_INGRESO);
        return;
      }
      clearPlate();
      patchUi({ operResult: null });
    };
    // Con un cupón de 100% el precio queda en $0: el cliente no está pagando
    // nada, así que no corresponde pedirle un método de pago (ver el mismo
    // criterio en movimientoContableDesdeVenta, que tampoco genera un
    // movimiento contable para esta venta).
    if (precio <= 0) {
      confirmarCobro({ metodo: undefined });
      return;
    }
    patchUi({
      modal: {
        type: "pago",
        monto: precio,
        descripcion: `Lavado único para ${cliente.nombre} (${cliente.patente})`,
        onConfirm: confirmarCobro,
        cliente,
      },
    });
  };

  const registrarLavadoWeb = async (cliente: Cliente = c) => {
    if (!lavadoWebPendiente) return;
    const patch = registrarIngresoLavadoWeb(data, cliente, lavadoWebPendiente, ui.perfilActual?.nombre);
    const ok = await commit(patch);
    if (!ok) {
      setGuardarErr(ERROR_GUARDADO_INGRESO);
      return;
    }
    clearPlate();
    patchUi({ operResult: null });
  };

  // Repasar sin cobro dentro del plazo de garantía (ver ingresoConGarantia),
  // desde su propio botón en el mesón.
  const registrarGarantia = (cliente: Cliente = c) => hacerRegistro(true, cliente);

  const registrarPagado = (cliente: Cliente = c) => {
    // Dentro del plazo de garantía, "Lavado Full Túnel" no vuelve a cobrar
    // sin preguntar: lo más probable es que venga a repasar.
    if (ingresoConGarantia(data.ingresos, cliente.id)) {
      patchUi({
        modal: {
          type: "confirm",
          mensaje: `Este vehículo pasó hace menos de 45 minutos. ¿Desea que pase nuevamente por garantía, sin cobro?`,
          confirmLabel: "Sí, ingresar por garantía",
          danger: false,
          onConfirm: () => hacerRegistro(true, cliente),
        },
      });
      return;
    }
    cobrarLavadoUnico(cliente);
  };

  // Solo túnel, sin aspirado (ver SOLO_TUNEL_KEY): cobra y da ingreso, como
  // el lavado único pero a su propio precio. El único cupón que lo rebaja es
  // el de primera vez del bot (cuponSoloTunel, ver cuponValeEnSoloTunel); el
  // resto de los descuentos de la patente son para el Lavado Full Túnel.
  const cobrarSoloTunel = (cliente: Cliente) => {
    if (precioSoloTunel(data.precios) <= 0) return;
    const precio = precioSoloTunelFinal;
    patchUi({
      modal: {
        type: "pago",
        monto: precio,
        descripcion: `Solo túnel (sin aspirado) para ${cliente.nombre} (${cliente.patente})${cuponSoloTunel ? ` con el código ${cuponSoloTunel.codigo}` : ""}`,
        cliente,
        onConfirm: async (pago: PagoInfo) => {
          const ahora = new Date().toISOString();
          const venta: Venta = {
            id: uidVenta(),
            clienteId: cliente.id,
            patente: cliente.patente,
            nombre: cliente.nombre,
            plan: cliente.plan || "",
            precio,
            tipo: SOLO_TUNEL_KEY,
            fecha: ahora,
            creadoPor: ui.perfilActual?.nombre || "",
            metodoPago: pago.metodo,
            voucher: pago.voucher,
            ...pago.documento,
            viaCupon: !!cuponSoloTunel,
            cuponCodigo: cuponSoloTunel?.codigo,
          };
          const patch = registrarIngreso(data, cliente, ui.perfilActual?.nombre);
          const ok = await commitConFicha(
            {
              ...patch,
              ventas: [venta, ...data.ventas],
              ...(cuponSoloTunel
                ? {
                    cupones: data.cupones.map((x) =>
                      x.id === cuponSoloTunel.id ? marcarDescuentoUsado(cuponSoloTunel, cliente.patente, ui.perfilActual?.nombre, ahora) : x
                    ),
                  }
                : {}),
            },
            cliente,
            pago
          );
          if (!ok) {
            setGuardarErr(ERROR_GUARDADO_INGRESO);
            return;
          }
          clearPlate();
          patchUi({ operResult: null });
        },
      },
    });
  };

  // Solo aspirado (ver ZONA_ASPIRADO_KEY): uso de la zona de aspirado
  // autoservicio sin lavado. Es solo una venta: el auto no pasa por el túnel,
  // así que no registra Ingreso ni suma visita. Sin cupón: los descuentos de
  // la patente son para el Lavado Full Túnel.
  const cobrarSoloAspirado = (cliente: Cliente) => {
    const precio = precioZonaAspirado(data.precios);
    if (precio <= 0) return;
    patchUi({
      modal: {
        type: "pago",
        monto: precio,
        descripcion: `Solo aspirado autoservicio (sin lavado) para ${cliente.nombre} (${cliente.patente})`,
        cliente,
        onConfirm: async (pago: PagoInfo) => {
          const venta: Venta = {
            id: uidVenta(),
            clienteId: cliente.id,
            patente: cliente.patente,
            nombre: cliente.nombre,
            plan: cliente.plan || "",
            precio,
            tipo: ZONA_ASPIRADO_KEY,
            fecha: new Date().toISOString(),
            creadoPor: ui.perfilActual?.nombre || "",
            metodoPago: pago.metodo,
            voucher: pago.voucher,
            ...pago.documento,
          };
          const ok = await commitConFicha({ ventas: [venta, ...data.ventas] }, cliente, pago);
          if (!ok) {
            setGuardarErr(ERROR_GUARDADO_INGRESO);
            return;
          }
          clearPlate();
          patchUi({ operResult: null });
        },
      },
    });
  };

  // Pack de lavados en el mesón (Promo 2 o 5 Lavados, ver PROMOS_LAVADOS):
  // cobra, deja la Venta y entrega todos los tickets sin usar. La venta no
  // registra ingreso (ver entregarPromoLavados): al guardar queda abierta la
  // ficha, y si el auto entra ahora se usa "Usar 1 ticket e ingresar". El
  // cupón de descuento de la patente no se le resta: ya es una promoción.
  const cobrarPromoLavados = (cliente: Cliente, promo: IdPromoLavados) => {
    const precio = precioPromoLavados(data.precios, promo);
    if (precio <= 0) return;
    patchUi({
      modal: {
        type: "pago",
        monto: precio,
        descripcion: `Promo ${PROMOS_LAVADOS[promo].lavados} lavados para ${cliente.nombre} (${cliente.patente}) — solo la venta, no registra ingreso`,
        cliente,
        onConfirm: async (pago: PagoInfo) => {
          const venta: Venta = {
            id: uidVenta(),
            clienteId: cliente.id,
            patente: cliente.patente,
            nombre: cliente.nombre,
            plan: cliente.plan || "",
            precio,
            tipo: PROMOS_LAVADOS[promo].key,
            fecha: new Date().toISOString(),
            creadoPor: ui.perfilActual?.nombre || "",
            metodoPago: pago.metodo,
            voucher: pago.voucher,
            ...pago.documento,
          };
          const patch = entregarPromoLavados(data, cliente, precio, ui.perfilActual?.nombre, promo);
          const ok = await commitConFicha({ ...patch, ventas: [venta, ...data.ventas] }, cliente, pago);
          if (!ok) {
            setGuardarErr(ERROR_GUARDADO_INGRESO);
            return;
          }
          // Queda la ficha abierta con los tickets nuevos a la vista.
        },
      },
    });
  };

  // Promo 5 Tickets VIP (ver PROMO_VIP_KEY) y Promo 2 Tickets 15 Días (ver
  // PROMO_RECOMPRA_2_KEY): el mismo cobro que un pack; el precio y la ventana
  // ya los resolvió useOperadorFoundResult.
  const cobrarRecompra = (
    cliente: Cliente,
    precio: number,
    tipo: string,
    detalle: string,
    entregar: typeof entregarPromoVip
  ) => {
    if (precio <= 0) return;
    patchUi({
      modal: {
        type: "pago",
        monto: precio,
        descripcion: `${tipo} para ${cliente.nombre} (${cliente.patente}): ${detalle} — solo la venta, no registra ingreso`,
        cliente,
        onConfirm: async (pago: PagoInfo) => {
          const venta: Venta = {
            id: uidVenta(),
            clienteId: cliente.id,
            patente: cliente.patente,
            nombre: cliente.nombre,
            plan: cliente.plan || "",
            precio,
            tipo,
            fecha: new Date().toISOString(),
            creadoPor: ui.perfilActual?.nombre || "",
            metodoPago: pago.metodo,
            voucher: pago.voucher,
            ...pago.documento,
          };
          const patch = entregar(data, cliente, precio, ui.perfilActual?.nombre);
          const ok = await commitConFicha({ ...patch, ventas: [venta, ...data.ventas] }, cliente, pago);
          if (!ok) {
            setGuardarErr(ERROR_GUARDADO_INGRESO);
            return;
          }
          // Queda la ficha abierta con los tickets nuevos a la vista.
        },
      },
    });
  };

  const cobrarPromoVip = (cliente: Cliente, precio: number) =>
    cobrarRecompra(cliente, precio, PROMO_VIP_KEY, `${TICKETS_VIP_PATENTE} para su auto + 1 libre`, entregarPromoVip);
  const cobrarPromoRecompra2 = (cliente: Cliente, precio: number) =>
    cobrarRecompra(cliente, precio, PROMO_RECOMPRA_2_KEY, "2 lavados para su auto", entregarPromoRecompra2);

  // El upgrade va una vez por lavado, y el cliente pudo comprarlo en la web (o
  // en otro equipo) con esta pantalla ya abierta: se pregunta a la base al abrir
  // el cobro, y otra vez si el guardado lo rechaza (ver duplicaUpgradeLavado).
  // `propia`: la venta que este mismo cobro intentó guardar. Si es esa la que
  // está, no es otra compra: se grabó y falló otra cosa (los tickets, o la señal
  // al responder), y cobrar de nuevo sería el error.
  const revisarUpgrade = async (cliente: Cliente, propia?: string): Promise<string | null> => {
    const v = await upgradeYaVendido(cliente.id);
    if (!v) return null;
    if (v.id === propia) {
      return "La venta quedó guardada, pero algo falló al terminar. No la cobres de nuevo: recarga la página y revisa que tenga sus tickets. Si no le aparecen, avisa a Administración.";
    }
    const donde = v.tipo.endsWith("(Web)") ? "en la web" : `en el local${v.creadoPor ? ` (${v.creadoPor})` : ""}`;
    return `Este lavado ya tiene su upgrade: se compró ${donde} (${fmtFecha(v.fecha)}, ${fmtHora(v.fecha)}). No lo cobres de nuevo: recarga la página para ver sus tickets y, si no le aparecen, avisa a Administración.${propia ? " Si el cliente alcanzó a pagar dos veces, devuélvele una." : ""}`;
  };

  // Ni se guardó ni se pudo preguntar: sin señal, o el cliente tiene un pago
  // web confirmándose en este momento (ver conCandadoUpgrade).
  const ERROR_UPGRADE_SIN_REVISAR =
    "No se pudo guardar, y tampoco revisar si el cliente lo compró en la web. No le cobres de nuevo: recarga la página y revisa su ficha antes de reintentar.";

  // Upgrade a Promo 4 Lavados (ver UPGRADE_PACK_KEY): cobra el adicional y
  // deja los 3 tickets que le faltan al lavado único que ya pagó. Sin
  // cupón, como los packs.
  const cobrarUpgradePack = (cliente: Cliente, upgrade: { precio: number; lavado: Venta }) => {
    patchUi({
      modal: {
        type: "pago",
        monto: upgrade.precio,
        descripcion: `${TICKETS_UPGRADE_PACK} lavados más (Promo 4 lavados) para ${cliente.nombre} (${cliente.patente})`,
        cliente,
        revisarAntes: () => revisarUpgrade(cliente),
        onConfirm: async (pago: PagoInfo) => {
          const venta: Venta = {
            id: uidVenta(),
            clienteId: cliente.id,
            patente: cliente.patente,
            nombre: cliente.nombre,
            plan: cliente.plan || "",
            precio: upgrade.precio,
            tipo: UPGRADE_PACK_KEY,
            fecha: new Date().toISOString(),
            creadoPor: ui.perfilActual?.nombre || "",
            metodoPago: pago.metodo,
            voucher: pago.voucher,
            ...pago.documento,
          };
          const patch = entregarUpgradePack(data, cliente, upgrade.lavado, upgrade.precio, ui.perfilActual?.nombre);
          const ok = await commitConFicha({ ...patch, ventas: [venta, ...data.ventas] }, cliente, pago);
          if (!ok) {
            setGuardarErr((await revisarUpgrade(cliente, venta.id).catch(() => ERROR_UPGRADE_SIN_REVISAR)) ?? ERROR_GUARDADO_INGRESO);
            return;
          }
          clearPlate();
          patchUi({ operResult: null });
        },
      },
    });
  };

  // Upgrade del lavado con descuento (ver UPGRADE_DESCUENTO_KEY): el mismo
  // cobro que cobrarUpgradePack, pero deja una Promo 2 Lavados entera.
  const cobrarUpgradeDescuento = (cliente: Cliente, upgrade: { precio: number; lavado: Venta }) => {
    patchUi({
      modal: {
        type: "pago",
        monto: upgrade.precio,
        descripcion: `${TICKETS_UPGRADE_DESCUENTO} lavados más (lavado con descuento) para ${cliente.nombre} (${cliente.patente})`,
        cliente,
        revisarAntes: () => revisarUpgrade(cliente),
        onConfirm: async (pago: PagoInfo) => {
          const venta: Venta = {
            id: uidVenta(),
            clienteId: cliente.id,
            patente: cliente.patente,
            nombre: cliente.nombre,
            plan: cliente.plan || "",
            precio: upgrade.precio,
            tipo: UPGRADE_DESCUENTO_KEY,
            fecha: new Date().toISOString(),
            creadoPor: ui.perfilActual?.nombre || "",
            metodoPago: pago.metodo,
            voucher: pago.voucher,
            ...pago.documento,
          };
          const patch = entregarUpgradeDescuento(data, cliente, upgrade.precio, ui.perfilActual?.nombre);
          const ok = await commitConFicha({ ...patch, ventas: [venta, ...data.ventas] }, cliente, pago);
          if (!ok) {
            setGuardarErr((await revisarUpgrade(cliente, venta.id).catch(() => ERROR_UPGRADE_SIN_REVISAR)) ?? ERROR_GUARDADO_INGRESO);
            return;
          }
          clearPlate();
          patchUi({ operResult: null });
        },
      },
    });
  };

  // Canje sin código de un ticket que autoriza a esta patente (Promo 2
  // Lavados, Pack de Tickets con flota — ver ticketsVigentesDePatente): el
  // mismo registro que el canje por código del panel (registrarIngresoCupon).
  const usandoTicketRef = useRef(false);
  const pasoEnOtroEquipoRef = useRef(false);
  const usarTicket = async (cliente: Cliente, ticketEnMemoria: Cupon) => {
    if (pasoEnOtroEquipoRef.current || patenteYaPasoHoy(data.ingresos, cliente.patente)) {
      setTicketErr(MSG_TICKET_YA_PASO_HOY);
      return;
    }
    // Un segundo toque mientras se relee el ticket registraría dos ingresos.
    if (usandoTicketRef.current) return;
    usandoTicketRef.current = true;
    setTicketErr("");
    try {
      // La lista sale de la copia del mesón: pudo usarse en otro equipo, o el
      // dueño del pack sacar esta patente desde Mi Cuenta (ver conReglaVigente).
      const ticket = await conReglaVigente(ticketEnMemoria, cliente.patente);
      // Lo usó este mismo auto hoy, en otro equipo: su ingreso no está en la
      // copia, y un segundo toque le quemaría otro ticket por la misma pasada.
      pasoEnOtroEquipoRef.current =
        ticket.usado &&
        normPlate(ticket.patenteUso) === normPlate(cliente.patente) &&
        !!ticket.fechaUso &&
        diaCaja(ticket.fechaUso) === diaCaja(new Date().toISOString());
      const noSirve = pasoEnOtroEquipoRef.current
        ? MSG_TICKET_YA_PASO_HOY
        : ticket.usado
        ? "Ese ticket ya se usó en otro equipo. Si le quedan más, vuelve a tocar el botón"
        : patenteAutorizadaParaCupon(ticket, cliente.patente)
          ? restriccionDeUso(ticket)
          : "Este ticket ya no está autorizado para esta patente: el dueño del pack cambió la regla";
      if (noSirve) {
        // Sin actualizar la copia, el botón sigue ofreciendo este mismo ticket.
        aplicarLocal((d) => ({ cupones: d.cupones.map((x) => (x.id === ticket.id ? ticket : x)) }));
        setTicketErr(noSirve);
        return;
      }
      const ok = await commit(registrarIngresoCupon(data, cliente, ticket, ui.perfilActual?.nombre));
      if (!ok) {
        setTicketErr(ERROR_GUARDADO_INGRESO);
        return;
      }
      clearPlate();
      patchUi({ operResult: null });
    } finally {
      usandoTicketRef.current = false;
    }
  };

  return {
    registrar,
    registrarDetailing,
    registrarLavadoWeb,
    registrarPagado,
    registrarGarantia,
    cobrarLavadoUnico,
    cobrarSoloTunel,
    cobrarSoloAspirado,
    cobrarPromoLavados,
    cobrarUpgradePack,
    cobrarUpgradeDescuento,
    cobrarPromoVip,
    cobrarPromoRecompra2,
    usarTicket,
  };
}
