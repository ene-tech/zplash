"use client";

import { useState } from "react";
import { MoreVertical } from "lucide-react";
import { PASES_INCLUIDOS_X3, PASES_INCLUIDOS_X5, PLANES, PLAN_X3, fmtCaducidad, fmtCLP, fmtFecha, fmtVencimiento, formatoPatente, ilimitadoVencido, pasesIncluidos } from "@/lib/helpers";
import type { OfertaPlan } from "@/lib/helpers";
import type { VehiculoSesion } from "@/lib/sesionCliente";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SolicitudCambioPatente } from "@/components/cliente/miCuenta/SolicitudCambioPatente";
import { QuitarVehiculo } from "@/components/cliente/miCuenta/QuitarVehiculo";
import { EditarAlias } from "@/components/cliente/miCuenta/EditarAlias";
import { EliminarPlan } from "@/components/cliente/miCuenta/EliminarPlan";
import { WHATSAPP_SUSCRIPCIONES, WHATSAPP_SUSCRIPCIONES_URL } from "@/lib/whatsapp";
import { AvisoPasaAX5 } from "@/components/cliente/AvisoPasaAX5";
import {
  esCompraTicket,
  useOfertaPlan,
  type TarjetaGuardada,
  type TipoConfirmable,
  type TipoOfertaPlan,
} from "@/components/cliente/miCuenta/useOfertaPlan";
import { redirigirAInscripcionOneclick } from "@/lib/webpayClient";
import { LavadosApp } from "@/components/cliente/miCuenta/PiezasApp";
import { OpcionCompra } from "@/components/cliente/miCuenta/OpcionCompra";
import Patente from "@/components/cliente/Patente";
import { TicketDescuento } from "@/components/cliente/miCuenta/TicketDescuento";
import { valorDescuento } from "@/lib/helpers/beneficiosCuenta";

type Accion = "cambio" | "quitar" | "eliminar-plan" | "alias" | null;

const NOMBRE_OFERTA: Record<TipoOfertaPlan, string> = {
  renovacion_temprana: "Renovación anticipada",
  reactivacion: "Reactivación de plan",
  contratacion: `Contratación ${PLANES[0]}`,
  contratacion_x3: `Contratación ${PLAN_X3}`,
};

// Plan que contrata cada oferta al inscribir la tarjeta: solo la del X3 lo
// dice, las demás son el X5 de siempre (undefined en /inscribir).
function planDeOferta(tipo: TipoOfertaPlan): string | undefined {
  return tipo === "contratacion_x3" ? PLAN_X3 : undefined;
}

// "Tu plan vence en X días/hoy" — compartido entre el banner de oferta real y
// el de recordatorio sin oferta (ver sinOfertaReal más abajo).
function fraseVenceEn(diasRestantes: number): string {
  return "Tu plan vence en " + (diasRestantes <= 0 ? "hoy" : diasRestantes + " día" + (diasRestantes === 1 ? "" : "s"));
}

// Tarjeta de "Mis vehículos" en Mi Cuenta. "Solicitar cambio de patente" y
// "Quitar de mi cuenta" viven en el menú "⋮" de la esquina superior derecha
// (mismo patrón que MobileRowMenu en el panel de operador) en vez de ir como
// botones sueltos — SolicitudCambioPatente/QuitarVehiculo quedan montados
// siempre (así conservan su propio estado de error/envío) y solo se les
// controla la visibilidad vía `abierto`.
export function VehiculoCard({
  v,
  oferta,
  ticketReactivacion,
  lavados,
  tarjeta,
  descuento,
  renovacionWoo,
  email,
  onActualizado,
  vista = "completa",
  onVerOpciones,
}: {
  v: VehiculoSesion;
  // App nativa (ver MiCuentaTab): "estado" va en Cuenta (sin las tarjetas de
  // compra, con un botón a Comprar) y "ofertas" en Comprar (solo la venta).
  // La web sigue con "completa".
  vista?: "completa" | "estado" | "ofertas";
  onVerOpciones?: () => void;
  oferta?: OfertaPlan;
  // Le queda el lavado full túnel gratis de la promo de reactivación (una
  // sola vez por cliente, ver otorgarTicketReactivacion).
  ticketReactivacion?: boolean;
  lavados?: { usados: number; incluidos: number; reponeEl: string; adicional?: { precio: number; vence: string } };
  tarjeta?: TarjetaGuardada;
  // Cupón que el server ya restó de los precios de `oferta` (ver
  // ofertaConCupon): acá solo se anuncia, para que el precio más bajo no se
  // lea como un error.
  descuento?: { codigo: string; beneficio: string; fechaCaducidad?: string; soloWeb?: boolean; soloPlanX3?: boolean; soloLavado?: boolean };
  // Su renovación automática todavía la cobra WooCommerce (ver
  // renovacionesLegacy en /api/cliente/mi-cuenta): eliminar el plan acá no la
  // daría de baja, así que la salida es escribirnos.
  renovacionWoo?: boolean;
  email: string;
  onActualizado: () => void;
}) {
  const [accion, setAccion] = useState<Accion>(null);
  const tieneCambioPatente = v.plan !== "Sin plan";
  // Dar de baja el plan solo tiene sentido con el plan ya vencido: vigente, el
  // cliente pagó por esos días (ver /api/cliente/mi-cuenta/eliminar-plan, que
  // valida lo mismo del lado del servidor).
  const planVencido = v.estado.cls === "bad" && !!v.vencimiento;
  // Con renovación Woo el botón mentiría: el endpoint solo cancela Oneclick y
  // la suscripción de WordPress quedaría viva cobrando. El server valida lo
  // mismo.
  const puedeEliminarPlan = planVencido && !renovacionWoo;
  const {
    pagando,
    confirmando,
    err: errOferta,
    rechazada,
    pedir,
    cancelarConfirmacion,
    confirmarConTarjeta,
    pagarPlanVencido,
    comprarLavadoUnico,
    comprarUpgradePack,
    comprarUpgradeDescuento,
    comprarPackLavados,
    comprarLavadoAdicional,
    pagarTicketConWebpay,
    // Sin tarjeta inscrita el plan no se puede cobrar: se manda a inscribir
    // una y ese retorno hace el primer cobro con el precio de la promoción
    // (ver promoPrimerCobroOneclick).
  } = useOfertaPlan(v.patente, tarjeta ?? null, onActualizado, (tipo) => registrarTarjeta(false, planDeOferta(tipo)));

  // Lo que dice el modal de confirmación: monto y nombre de lo que se cobra
  // contra la tarjeta guardada (una promoción de plan, un lavado o un pack).
  const montoConfirmable = (tipo: TipoConfirmable): number | undefined =>
    !esCompraTicket(tipo)
      ? montoOferta(tipo)
      : tipo === "lavado_unico"
        ? oferta?.contratacion?.lavadoUnico
        : oferta?.contratacion?.packs.find((p) => p.id === tipo)?.precio;
  const nombreConfirmable = (tipo: TipoConfirmable): string =>
    !esCompraTicket(tipo)
      ? NOMBRE_OFERTA[tipo]
      : tipo === "lavado_unico"
        ? "1 lavado Full Túnel"
        : `${oferta?.contratacion?.packs.find((p) => p.id === tipo)?.lavados ?? ""} lavados Full Túnel`;

  const montoOferta = (tipo: TipoOfertaPlan): number | undefined =>
    tipo === "renovacion_temprana"
      ? oferta?.renovacionAnticipada?.pPromo
      : tipo === "reactivacion"
        ? oferta?.reactivacion?.precio
        : tipo === "contratacion_x3"
          ? oferta?.contratacion?.primerCobroX3
          : oferta?.contratacion?.primerCobro;

  const ra = oferta?.renovacionAnticipada;
  // Sin tramo promocional (ahorro <= 0, o sea la renovación no queda más
  // barata que el precio normal): no hay nada nuevo que ofrecer, así que con
  // tarjeta guardada (se cobra sola) el banner no aporta y se esconde entero
  // — sin tarjeta, se reemplaza por un recordatorio simple invitando a
  // registrar una y renovar antes del vencimiento (ver render más abajo).
  const sinOfertaReal = !!ra && ra.ahorro <= 0;
  // Tarjeta que renueva el plan sola. La guardada al comprar tickets
  // (soloCompras) sirve para pagar de un toque pero no renueva nada: con ella
  // el recordatorio de vencimiento se sigue mostrando.
  const renuevaSola = !!tarjeta && !tarjeta.soloCompras;
  // El cupón de la patente ya viene restado del primer cobro (ver
  // ofertaConCupon): solo cuando queda por debajo del mensual hay algo que
  // tachar y que explicar.
  const co = oferta?.contratacion;
  const conDescuento = !!co && (co.primerCobro < co.mensual || co.primerCobroX3 < co.mensualX3);
  // Comprar de la app: las ofertas se compran con los renglones del número
  // grande (ver OpcionCompra); la web sigue con sus botones.
  const enApp = vista === "ofertas";
  const num = (n: number) => (enApp ? n : undefined);
  // ...y van sueltos, sin recuadro ni títulos (pedido del dueño, 20-dic-2026):
  // la patente ya está elegida arriba. Solo quedan las condiciones, en chico.
  const caja = enApp ? "app-oferta" : "offer-card";
  const verEstado = vista !== "ofertas";
  const verOfertas = vista !== "estado";
  // Mismas condiciones que pintan cada tarjeta de compra más abajo.
  const hayOfertas =
    !!(ra && !(sinOfertaReal && renuevaSola)) ||
    !!oferta?.reactivacion ||
    !!oferta?.pagoVencido ||
    !!oferta?.upgradePack ||
    !!oferta?.upgradeDescuento ||
    !!co ||
    !!(lavados?.adicional && v.estado.cls !== "bad");

  const [inscribiendo, setInscribiendo] = useState(false);
  const [errInscripcion, setErrInscripcion] = useState("");
  // Sin tarjeta inscrita los botones de promoción salen a Transbank a
  // inscribir una (es la única forma de pagar el plan), así que hay que
  // decirlo antes de que el cliente apriete, no después.
  const ocupado = pagando !== null || inscribiendo;
  // Con la tarjeta de solo compras, pagar el plan la deja renovando sola: se
  // dice antes de apretar (ver cobrarOfertaOneclick / cobrarSuscripcion).
  const avisoInscripcion = (!tarjeta || tarjeta.soloCompras) && (
    <div className="hint" style={{ color: "var(--gray)", fontSize: 12, lineHeight: 1.5, marginBottom: 12 }}>
      {tarjeta
        ? "Se cobra a tu tarjeta guardada y desde ahí tu plan se renueva solo cada mes (puedes pausarlo cuando quieras)."
        : "Se inscribe tu tarjeta para el pago automático mensual y el cobro se hace al instante."}
    </div>
  );

  // Condiciones de los planes a contratar: en la web van antes de las opciones
  // y en la app justo bajo los planes.
  const notasPlanes = co && (
    <>
      {conDescuento && (
        <div className="hint" style={{ color: "var(--gray)", fontSize: 12, lineHeight: 1.5, marginBottom: 12 }}>
          Tu descuento se aplica en este primer mes. Desde el siguiente, {fmtCLP(co.mensual)}/mes el {PLANES[0]} o{" "}
          {fmtCLP(co.mensualX3)}/mes el {PLAN_X3}.
        </div>
      )}
      {avisoInscripcion}
    </>
  );

  // Mismo endpoint que AgregarTarjeta pero sin el paso de elegir
  // patente/email: acá ya se sabe ambos por contexto. `soloGuardar` decide si
  // la inscripción además cobra al volver: false = está pagando el plan (es
  // la única forma de pagarlo sin tarjeta guardada), true = solo deja la
  // tarjeta lista para el cobro automático del vencimiento.
  //
  // `plan` es el que cobrará la tarjeta (ver suscripcionesOneclick.plan):
  // undefined = el X5 de siempre.
  async function registrarTarjeta(soloGuardar = true, plan?: string) {
    setErrInscripcion("");
    setInscribiendo(true);
    try {
      const res = await fetch("/api/pagos/oneclick/inscribir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patente: v.patente, email, soloGuardar, plan }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrInscripcion(data.error || "No se pudo iniciar la inscripción");
        setInscribiendo(false);
        return;
      }
      redirigirAInscripcionOneclick(data.url, data.token, !soloGuardar);
    } catch {
      setErrInscripcion("Sin conexión. Intenta de nuevo.");
      setInscribiendo(false);
    }
  }

  return (
    <div className={vista === "estado" ? `vehicle-card app-hero ${v.estado.cls}` : enApp ? undefined : "vehicle-card"}>
      {!enApp && (
      <div className="cabecera">
        <div className="cabecera-id">
          <Patente patente={v.patente} />
          {/* En la app "Sin plan" ya lo dice la píldora y acá se cortaba. */}
          {!(vista === "estado" && v.plan === v.estado.label) && <span className="plan-inline">{v.plan}</span>}
        </div>
        <div className="cabecera-acciones">
          <span className={`status-pill ${v.estado.cls}`}>{v.estado.label}</span>
          {verEstado && (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Más acciones" />}>
              <MoreVertical size={16} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setAccion("alias")}>{v.alias ? "Cambiar alias" : "Ponerle un alias"}</DropdownMenuItem>
              {tieneCambioPatente && (
                <DropdownMenuItem onClick={() => setAccion("cambio")}>Solicitar cambio de patente</DropdownMenuItem>
              )}
              {puedeEliminarPlan && (
                <DropdownMenuItem variant="destructive" onClick={() => setAccion("eliminar-plan")}>
                  Eliminar Plan
                </DropdownMenuItem>
              )}
              <DropdownMenuItem variant="destructive" onClick={() => setAccion("quitar")}>
                Eliminar esta patente de mi cuenta
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          )}
        </div>
      </div>
      )}
      {/* Para el cliente con flota: de quién es este vehículo. */}
      {!enApp && v.alias && <div className="alias-vehiculo">{v.alias}</div>}
      {verEstado && (
        <>
      {v.vencimiento &&<div style={{ color: "var(--gray)", fontSize: 12.5, marginTop: 6 }}>{v.estado.cls === "bad" ? "Fue válido" : "Válido"} hasta el {fmtVencimiento(v.vencimiento)} (incluido)</div>}
      {/* Reemplaza a "Eliminar Plan" en el menú "⋮" para el cliente Woo: sin
          esto el botón no aparece y no queda ninguna salida a la vista. */}
      {planVencido && renovacionWoo && (
        <div style={{ color: "var(--gray)", fontSize: 12.5, marginTop: 6 }}>
          Tu renovación automática la maneja nuestro sistema anterior. Para darla de baja escríbenos al{" "}
          <a href={WHATSAPP_SUSCRIPCIONES_URL} target="_blank" rel="noopener noreferrer" style={{ color: "var(--gold)" }}>
            {WHATSAPP_SUSCRIPCIONES}
          </a>
          .
        </div>
      )}
      {/* Solo planes con tope (X5): el server manda `lavados` únicamente para
          esos (ver pasesIncluidos). Con el plan vencido el ciclo ya no corre,
          así que el contador confunde más de lo que informa. */}
      {lavados && v.estado.cls !== "bad" && vista === "estado" && <LavadosApp {...lavados} />}
      {lavados && v.estado.cls !== "bad" && vista !== "estado" && (
        <div style={{ color: "var(--gray)", fontSize: 12.5, marginTop: 4 }}>
          Llevas <strong style={{ color: "var(--white)" }}>{lavados.usados} de {lavados.incluidos}</strong> lavados de este período
          {lavados.usados >= lavados.incluidos ? ` — vuelves a tener ${lavados.incluidos} el ${fmtFecha(lavados.reponeEl)}` : ` (se reponen el ${fmtFecha(lavados.reponeEl)})`}
        </div>
      )}
      {/* Ya usó los lavados del período: uno aparte, como en el mesón (ver
          ofertaLavadoAdicional). Queda como ticket para esta patente. En
          Cuenta va bajo el contador; en Comprar y en la web, con las ofertas. */}
      {lavados?.adicional && v.estado.cls !== "bad" && vista === "estado" && (
        <div style={{ marginTop: 12 }}>
          <OpcionCompra
            numero={1}
            titulo={pagando === "lavado_adicional" ? "Redirigiendo..." : "1 lavado adicional"}
            sub={`Full Túnel · válido hasta el ${fmtCaducidad(lavados.adicional.vence)} (incluido)`}
            precio={fmtCLP(lavados.adicional.precio)}
            onClick={comprarLavadoAdicional}
            disabled={pagando !== null}
          />
        </div>
      )}

      {/* En la app (Cuenta) el descuento se muestra como cupón disponible —
          ej. el que manda la regla "cerca del local" por push— y no como nota
          de precio, porque la tarjeta ya no tiene los precios debajo. */}
      {descuento && vista === "estado" && (
        <div style={{ marginTop: 16 }}>
          <TicketDescuento
            valor={valorDescuento(descuento.beneficio)}
            para={descuento.soloPlanX3 ? `Primer mes del ${PLAN_X3}` : "Lavado Full Túnel"}
            uso={descuento.soloPlanX3 || descuento.soloWeb ? "Se aplica al comprar en Comprar" : "Di tu patente en el mesón o compra acá"}
            hasta={descuento.fechaCaducidad}
            talon={formatoPatente(v.patente)}
          />
        </div>
      )}
      {/* En Comprar de la app va como ticket, bajo las patentes (MiCuentaTab). */}
      {descuento && vista === "completa" && (
        <div style={{ color: "var(--green)", fontSize: 12.5, marginTop: 6 }}>
          Cupón {descuento.codigo} ({descuento.beneficio}) — ya aplicado en {descuento.soloPlanX3 ? `el primer mes del ${PLAN_X3}` : descuento.soloLavado ? "el lavado único de abajo" : "los precios de abajo"}.
        </div>
      )}
      {vista === "estado" && hayOfertas && onVerOpciones && (
        <button type="button" className="btn" style={{ width: "100%", marginTop: 12 }} onClick={onVerOpciones}>
          Ver opciones para esta patente
        </button>
      )}
        </>
      )}

      {verOfertas && (
        <>
      {/* Sin plan siempre hay algo que comprar: si falta es que aún no carga
          (patente recién agregada). */}
      {vista === "ofertas" && !hayOfertas && v.plan !== "Sin plan" && (
        <div style={{ color: "var(--gray)", fontSize: 13, marginTop: 10 }}>
          Por ahora no hay compras disponibles para esta patente: su plan está al día.
        </div>
      )}
      {oferta && <AvisoPasaAX5 plan={v.plan} vencimiento={v.estado.cls !== "bad" ? v.vencimiento : null} />}
      {lavados?.adicional && v.estado.cls !== "bad" && (
        // En Comprar el número grande sobresale por arriba (ver OpcionCompra).
        <div style={{ marginTop: enApp ? 34 : 12 }}>
          <OpcionCompra
            numero={1}
            titulo={pagando === "lavado_adicional" ? "Redirigiendo..." : "1 lavado adicional"}
            sub={`Full Túnel · válido hasta el ${fmtCaducidad(lavados.adicional.vence)} (incluido)`}
            precio={fmtCLP(lavados.adicional.precio)}
            onClick={comprarLavadoAdicional}
            disabled={pagando !== null}
          />
        </div>
      )}

      {ra && !(sinOfertaReal && renuevaSola) && (
        <div className={caja}>
          {sinOfertaReal && tarjeta?.soloCompras ? (
            // Ya tiene tarjeta (la de compras): no hay que registrar otra, se
            // renueva con ella y desde ahí queda renovando sola.
            <>
              <div className="offer-head">
                {!enApp && <span className="badge">Recordatorio</span>}
                <h4>{ra.diasRestantes === undefined ? "Tu plan está por vencer" : fraseVenceEn(ra.diasRestantes)}</h4>
              </div>
              <div className="msg">
                Renueva tu {PLANES[0]} antes del vencimiento con tu tarjeta guardada para mantener tu precio ({fmtCLP(ra.pPromo)}).
              </div>
              {avisoInscripcion}
              <button className="btn secondary" onClick={() => pedir("renovacion_temprana")} disabled={ocupado}>
                {pagando === "renovacion_temprana" ? "Procesando..." : "Renovar con mi tarjeta"}
              </button>
            </>
          ) : sinOfertaReal ? (
            <>
              <div className="offer-head">
                {!enApp && <span className="badge">Recordatorio</span>}
                <h4>{ra.diasRestantes === undefined ? "Tu plan está por vencer" : fraseVenceEn(ra.diasRestantes)}</h4>
              </div>
              <div className="msg">
                Registra una tarjeta y renueva tu {PLANES[0]} antes del vencimiento para mantener tu precio de compra ({fmtCLP(ra.pPromo)}).
              </div>
              {errInscripcion && <div className="err">{errInscripcion}</div>}
              <div className="offer-actions" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" className="btn secondary" onClick={() => registrarTarjeta()} disabled={inscribiendo}>
                  {inscribiendo ? "Redirigiendo..." : "REGISTRAR TARJETA - PAGO AUTOMÁTICO"}
                </button>
              </div>
            </>
          ) : (
            <>
              {!enApp && (
                <>
                <div className="offer-head">
                  <span className="badge">Oferta</span>
                  <h4>{ra.diasRestantes === undefined ? "Renovación anticipada disponible" : fraseVenceEn(ra.diasRestantes)}</h4>
                </div>
                <div className="msg">Renueva tu {PLANES[0]} ahora mismo a precio preferencial.</div>
                <div className="price-row">
                  <span className="old">{fmtCLP(ra.pNormal)}</span>
                  <span className="new">{fmtCLP(ra.pPromo)}</span>
                  <span className="save">Ahorras {fmtCLP(ra.ahorro)}</span>
                </div>
                </>
              )}
              <div className="hint" style={{ color: "var(--gray)", fontSize: 12, lineHeight: 1.5, marginBottom: 12 }}>
                Renovar ahora suma un mes a la fecha de vencimiento de tu plan actual: no pierdes los días que ya tienes.
              </div>
              {avisoInscripcion}
              {enApp ? (
                <OpcionCompra
                  plan
                  numero={PASES_INCLUIDOS_X5}
                  titulo={pagando === "renovacion_temprana" ? "Procesando..." : inscribiendo ? "Redirigiendo..." : v.requiereValidacionX5 ? `Contratar ${PLANES[0]}` : `Renovar ${PLANES[0]}`}
                  sub={`${PASES_INCLUIDOS_X5} lavados al mes · ahorras ${fmtCLP(ra.ahorro)}`}
                  antes={ra.pNormal}
                  precio={fmtCLP(ra.pPromo)}
                  onClick={() => pedir("renovacion_temprana")}
                  disabled={ocupado}
                />
              ) : (
                <button className="btn secondary" onClick={() => pedir("renovacion_temprana")} disabled={ocupado}>
                  {pagando === "renovacion_temprana"
                    ? "Procesando..."
                    : inscribiendo
                      ? "Redirigiendo..."
                      : v.requiereValidacionX5
                        ? `Contratar ${PLANES[0]} a precio preferencial`
                        : "Renovar a precio preferencial"}
                </button>
              )}
            </>
          )}
        </div>
      )}
      {oferta?.reactivacion && (
        <div className={caja}>
          {!enApp && (
            <>
          <div className="offer-head">
            <span className="badge">Promoción</span>
            <h4>
              Tu plan venció hace {oferta.reactivacion.diasVencido} día{oferta.reactivacion.diasVencido === 1 ? "" : "s"}
            </h4>
          </div>
          <div className="msg">Activa tu {PLANES[0]} ahora mismo a precio preferencial.</div>
            <div className="price-row">
              <span className="new">{fmtCLP(oferta.reactivacion.precio)}</span>
            </div>
            </>
          )}
          {/* Lo emite tanto el cobro contra la tarjeta guardada (cobrar-oferta)
              como el primer cobro de una tarjeta recién inscrita (ver
              /api/pagos/oneclick/inscripcion/retorno), que son los dos únicos
              caminos para reactivar. */}
          {ticketReactivacion && (
            <div className="hint" style={{ color: "var(--green)", fontSize: 13, marginBottom: 12 }}>
              Incluye 1 lavado full túnel gratis por reactivar con tu tarjeta de pago automático, para usar en cualquier patente.
            </div>
          )}
          {oferta.reactivacion.pNormal > 0 && (
            <div className="hint" style={{ color: "var(--gray)", fontSize: 12, lineHeight: 1.5, marginBottom: 12 }}>
              Precio promocional solo por este primer mes. Después tu plan vuelve a {fmtCLP(oferta.reactivacion.pNormal)},
              pagándolo antes del vencimiento.
            </div>
          )}
          {avisoInscripcion}
          {enApp ? (
            <OpcionCompra
              plan
              numero={PASES_INCLUIDOS_X5}
              titulo={pagando === "reactivacion" ? "Procesando..." : inscribiendo ? "Redirigiendo..." : `Reactivar ${PLANES[0]}`}
              sub={`${PASES_INCLUIDOS_X5} lavados al mes`}
              precio={fmtCLP(oferta.reactivacion.precio)}
              nota={oferta.reactivacion.pNormal > 0 ? "1er mes" : undefined}
              onClick={() => pedir("reactivacion")}
              disabled={ocupado}
            />
          ) : (
            <button className="btn secondary" onClick={() => pedir("reactivacion")} disabled={ocupado}>
              {pagando === "reactivacion"
                ? "Procesando..."
                : inscribiendo
                  ? "Redirigiendo..."
                  : `Reactivar plan (${fmtCLP(oferta.reactivacion.precio)})`}
            </button>
          )}
        </div>
      )}
      {oferta?.pagoVencido && (
        <div className={caja}>
          {!enApp && (
            <>
          <div className="offer-head">
            <span className="badge">Plan vencido</span>
            <h4>
              Tu plan venció hace {oferta.pagoVencido.diasVencido} día{oferta.pagoVencido.diasVencido === 1 ? "" : "s"}
            </h4>
          </div>
          <div className="msg">Págalo cuando quieras y vuelves a pasar a lavar.</div>
            <div className="price-row">
              <span className="new">{fmtCLP(oferta.pagoVencido.precio)}</span>
            </div>
            </>
          )}
          <div className="hint" style={{ color: "var(--gray)", fontSize: 12, lineHeight: 1.5, marginBottom: 12 }}>
            {ilimitadoVencido(v)
              ? `El plan ilimitado no se renueva atrasado: contratas el ${PLANES[0]} y tu mes parte hoy.`
              : "Sigue siendo tu mismo plan, con los días de atraso ya corridos: no arranca un ciclo nuevo desde hoy."}
          </div>
          {/* Lo emite /api/pagos/webpay/retorno al aplicar este pago. */}
          {ticketReactivacion && (
            <div className="hint" style={{ color: "var(--green)", fontSize: 13, marginBottom: 12 }}>
              Incluye 1 lavado full túnel gratis, para usar en cualquier patente o regalárselo a quien quieras.
            </div>
          )}
          {enApp ? (
            <OpcionCompra
              plan
              numero={ilimitadoVencido(v) ? PASES_INCLUIDOS_X5 : (pasesIncluidos(v.plan) ?? undefined)}
              titulo={pagando === "renovacion" ? "Procesando..." : ilimitadoVencido(v) ? `Contratar ${PLANES[0]}` : "Pagar mi plan"}
              sub={ilimitadoVencido(v) ? `${PASES_INCLUIDOS_X5} lavados al mes` : v.plan}
              precio={fmtCLP(oferta.pagoVencido.precio)}
              onClick={pagarPlanVencido}
              disabled={pagando !== null}
            />
          ) : (
            <button className="btn secondary" onClick={pagarPlanVencido} disabled={pagando !== null}>
              {pagando === "renovacion"
                ? "Procesando..."
                : `${ilimitadoVencido(v) ? `Contratar ${PLANES[0]}` : "Pagar mi plan"} (${fmtCLP(oferta.pagoVencido.precio)})`}
            </button>
          )}
        </div>
      )}
      {/* Upgrade a Promo 4 Lavados (ver OfertaPlan.upgradePack): tickets
          para esta patente, por Webpay como los packs — no necesita tarjeta
          inscrita. */}
      {oferta?.upgradePack && (
        <div className={caja}>
          {!enApp && (
            <>
          <div className="offer-head">
            <span className="badge">Promoción</span>
            <h4>Completa tu Promo 4 lavados</h4>
          </div>
          <div className="msg">
            Pagaste un lavado único hace poco. Suma {oferta.upgradePack.tickets} lavados más para esta patente, válidos
            hasta el {fmtCaducidad(oferta.upgradePack.vence)} (incluido).
          </div>
            <div className="price-row">
              <span className="new">+{fmtCLP(oferta.upgradePack.precio)}</span>
            </div>
            </>
          )}
          {enApp ? (
            <OpcionCompra
              plan
              numero={`${oferta.upgradePack.tickets}x`}
              titulo={pagando === "upgrade_pack" ? "Redirigiendo..." : `Sumar ${oferta.upgradePack.tickets} lavados Full Túnel`}
              sub={`Válidos hasta el ${fmtCaducidad(oferta.upgradePack.vence)} (incluido)`}
              precio={`+${fmtCLP(oferta.upgradePack.precio)}`}
              onClick={comprarUpgradePack}
              disabled={ocupado}
            />
          ) : (
            <button className="btn secondary" onClick={comprarUpgradePack} disabled={ocupado}>
              {pagando === "upgrade_pack" ? "Redirigiendo..." : `Sumar ${oferta.upgradePack.tickets} lavados (+${fmtCLP(oferta.upgradePack.precio)})`}
            </button>
          )}
        </div>
      )}
      {/* Upgrade del lavado con descuento (ver OfertaPlan.upgradeDescuento):
          el mismo trato para el que pagó su lavado CON cupón, que no entra al
          de arriba — se lleva una Promo 2 Lavados entera. Nunca salen los dos
          juntos (ver calcularOfertasPlan). */}
      {oferta?.upgradeDescuento && (
        <div className={caja}>
          {!enApp && (
            <>
          <div className="offer-head">
            <span className="badge">Promoción</span>
            <h4>Suma {oferta.upgradeDescuento.tickets} lavados más</h4>
          </div>
          <div className="msg">
            Pagaste un lavado con descuento hace poco. Suma {oferta.upgradeDescuento.tickets} lavados más para esta patente,
            válidos hasta el {fmtCaducidad(oferta.upgradeDescuento.vence)} (incluido).
          </div>
            <div className="price-row">
              <span className="new">+{fmtCLP(oferta.upgradeDescuento.precio)}</span>
            </div>
            </>
          )}
          {enApp ? (
            <OpcionCompra
              plan
              numero={`${oferta.upgradeDescuento.tickets}x`}
              titulo={pagando === "upgrade_descuento" ? "Redirigiendo..." : `Sumar ${oferta.upgradeDescuento.tickets} lavados Full Túnel`}
              sub={`Válidos hasta el ${fmtCaducidad(oferta.upgradeDescuento.vence)} (incluido)`}
              precio={`+${fmtCLP(oferta.upgradeDescuento.precio)}`}
              onClick={comprarUpgradeDescuento}
              disabled={ocupado}
            />
          ) : (
            <button className="btn secondary" onClick={comprarUpgradeDescuento} disabled={ocupado}>
              {pagando === "upgrade_descuento"
                ? "Redirigiendo..."
                : `Sumar ${oferta.upgradeDescuento.tickets} lavados (+${fmtCLP(oferta.upgradeDescuento.precio)})`}
            </button>
          )}
        </div>
      )}
      {/* Cliente "Sin plan": nunca contrató, así que ninguna de las tarjetas de
          arriba le aplica (ver OfertaPlan.contratacion). Es la única puerta de
          compra que tiene en Mi Cuenta — sin ella su tarjeta mostraba el cupón
          de descuento y nada más. El plan se contrata inscribiendo la tarjeta,
          igual que en /pagar: es la única forma de pagarlo por web. */}
      {oferta?.contratacion && (
        <div className={caja}>
          {!enApp && (
            <>
          <div className="offer-head">
            <span className="badge">Sin plan</span>
            <h4>Contrata tu plan</h4>
          </div>
          <div className="msg">Lavados Full Túnel sin filas y sin tocar el auto, con cobro automático mensual. Elige cuántos al mes:</div>
          <div className="hint" style={{ color: "var(--gray)", fontSize: 12, lineHeight: 1.5, marginBottom: 8 }}>
            Cargo mensual automático a tu tarjeta.
          </div>
          {notasPlanes}
            </>
          )}
          {errInscripcion && <div className="err">{errInscripcion}</div>}
          {/* pedir(), no registrarTarjeta() directo: con tarjeta guardada
              cobra contra ella (confirmación + /cobrar-oferta) y solo manda a
              inscribir cuando no hay ninguna, vía onSinTarjeta — igual que las
              otras ofertas de esta tarjeta. Llamar a registrarTarjeta siempre
              le dejaba la tarjeta activa en "pendiente" al cliente que
              abandonaba Transbank. */}
          {/* Cada opción es un renglón: qué compra a la izquierda, precio a
              la derecha. Antes eran botones-pastilla con todo el texto
              centrado, que en mobile saltaba a 3 líneas y no se leía. */}
          <div className={enApp ? "opciones-compra app" : "opciones-compra"}>
            <OpcionCompra
              plan
              numero={num(PASES_INCLUIDOS_X5)}
              titulo={inscribiendo ? "Redirigiendo..." : `Contratar ${PLANES[0]}`}
              sub={`${PASES_INCLUIDOS_X5} lavados al mes · cargo automático`}
              precio={fmtCLP(oferta.contratacion.primerCobro)}
              nota={oferta.contratacion.primerCobro < oferta.contratacion.mensual ? "1er mes" : "/mes"}
              onClick={() => pedir("contratacion")}
              disabled={ocupado}
            />
            <OpcionCompra
              plan
              numero={num(PASES_INCLUIDOS_X3)}
              titulo={inscribiendo ? "Redirigiendo..." : `Contratar ${PLAN_X3}`}
              sub={`${PASES_INCLUIDOS_X3} lavados al mes · cargo automático`}
              precio={fmtCLP(oferta.contratacion.primerCobroX3)}
              nota={oferta.contratacion.primerCobroX3 < oferta.contratacion.mensualX3 ? "1er mes" : "/mes"}
              onClick={() => pedir("contratacion_x3")}
              disabled={ocupado}
            />
            {enApp && (conDescuento || avisoInscripcion) && <div className="app-notas">{notasPlanes}</div>}
            <div className="opciones-compra-sep">O sin suscripción (válido 30 días)</div>
            {/* Alternativa sin compromiso: pagar un lavado suelto para esta
                misma patente sin tener que ir a /pagar a tipearla de nuevo.
                Con tarjeta guardada se cobra de un toque contra ella; sin
                tarjeta, por Webpay. El precio ya viene con el cupón restado
                (ofertaConCupon), igual que lo cobran los dos caminos. */}
            <OpcionCompra
              numero={num(1)}
              titulo={pagando === "lavado_unico" ? (confirmando ? "Cobrando..." : "Redirigiendo...") : "1 lavado Full Túnel"}
              sub="Pago único"
              precio={fmtCLP(oferta.contratacion.lavadoUnico)}
              onClick={comprarLavadoUnico}
              disabled={ocupado}
            />
            {/* Los packs de tickets de /tickets, por el mismo camino que el
                lavado y sin cupón (el precio que se ve es el que se cobra). */}
            {oferta.contratacion.packs.map((p) => (
              <OpcionCompra
                key={p.id}
                numero={num(p.lavados)}
                titulo={pagando === p.id ? (confirmando ? "Cobrando..." : "Redirigiendo...") : `${p.lavados} lavados Full Túnel`}
                sub={`Pack · ${fmtCLP(Math.round(p.precio / p.lavados))} c/u`}
                precio={fmtCLP(p.precio)}
                onClick={() => comprarPackLavados(p.id)}
                disabled={ocupado}
              />
            ))}
          </div>
        </div>
      )}
      {!confirmando && errOferta && <div className="err">{errOferta}</div>}

      {confirmando && tarjeta && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: 400 }}>
            <h3>Confirmar cobro</h3>
            <div style={{ color: "var(--white)", fontSize: 14, lineHeight: 1.5, marginBottom: 10 }}>
              Se cobrará <strong>{fmtCLP(montoConfirmable(confirmando) ?? 0)}</strong> ({nombreConfirmable(confirmando)}) a tu{" "}
              {tarjeta.cardTipo ? `${tarjeta.cardTipo} ` : "tarjeta "}
              terminada en <strong>{tarjeta.cardUltimosDigitos}</strong>.
            </div>
            {/* La tarjeta de solo compras pasa a renovar el plan al pagarlo con ella. */}
            {tarjeta.soloCompras && !esCompraTicket(confirmando) && (
              <div style={{ color: "var(--gray)", fontSize: 12.5, lineHeight: 1.5, marginBottom: 10 }}>
                Desde ahora tu plan se renovará solo cada mes con esta tarjeta. Puedes pausarlo cuando quieras desde Mi Cuenta.
              </div>
            )}
            {(errOferta || errInscripcion) && <div className="err">{errOferta || errInscripcion}</div>}
            <div className="modal-actions">
              <button type="button" className="btn ghost" onClick={cancelarConfirmacion} disabled={pagando !== null}>
                Cancelar
              </button>
              {/* Única salida cuando la tarjeta guardada no pasa: el plan no
                  se cobra por Webpay, así que se inscribe otra —la
                  inscripción reemplaza a la anterior y cobra al volver. Un
                  lavado o pack, en cambio, se paga con otra tarjeta por
                  Webpay sin tocar la guardada. */}
              {rechazada && (
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() =>
                    esCompraTicket(confirmando) ? pagarTicketConWebpay(confirmando) : registrarTarjeta(false, planDeOferta(confirmando))
                  }
                  disabled={inscribiendo}
                >
                  {inscribiendo ? "Redirigiendo..." : "Pagar con otra tarjeta"}
                </button>
              )}
              <button type="button" className="btn" onClick={confirmarConTarjeta} disabled={pagando !== null}>
                {pagando !== null ? "Cobrando..." : rechazada ? "Reintentar con esta tarjeta" : "Sí, cobrar"}
              </button>
            </div>
          </div>
        </div>
      )}
        </>
      )}

      {tieneCambioPatente && (
        <SolicitudCambioPatente
          patente={v.patente}
          plan={v.plan}
          vencimiento={v.vencimiento}
          patentePendiente={v.patentePendiente}
          patentePendienteDesde={v.patentePendienteDesde}
          abierto={accion === "cambio"}
          onCerrar={() => setAccion(null)}
          onActualizado={onActualizado}
        />
      )}
      {puedeEliminarPlan && (
        <EliminarPlan
          patente={v.patente}
          plan={v.plan}
          abierto={accion === "eliminar-plan"}
          onCerrar={() => setAccion(null)}
          onEliminado={onActualizado}
        />
      )}
      <EditarAlias
        patente={v.patente}
        alias={v.alias}
        abierto={accion === "alias"}
        onCerrar={() => setAccion(null)}
        onGuardado={onActualizado}
      />
      <QuitarVehiculo patente={v.patente} abierto={accion === "quitar"} onCerrar={() => setAccion(null)} onQuitado={onActualizado} />
    </div>
  );
}
