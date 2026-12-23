import CompraMetaPixel from "@/components/cliente/CompraMetaPixel";
import VolverBoton from "@/components/cliente/VolverBoton";
import { montoCompraAprobada } from "@/lib/pagos/montoAprobado";
import { citaDeOrden } from "@/lib/pagos/pagoCitaAgendada";

const MENSAJES: Record<string, { titulo: string; texto: string; cls: "ok" | "warn" | "bad"; volverHref: string; volverLabel: string }> = {
  ok: { titulo: "¡Pago exitoso!", texto: "Tu pago se procesó correctamente.", cls: "ok", volverHref: "/pagar", volverLabel: "Volver" },
  error: { titulo: "Pago rechazado", texto: "El pago no pudo procesarse. Puedes intentar de nuevo.", cls: "bad", volverHref: "/pagar", volverLabel: "Volver" },
  anulado: { titulo: "Pago cancelado", texto: "Cancelaste el pago antes de completarlo.", cls: "warn", volverHref: "/pagar", volverLabel: "Volver" },
  // El lavado ya tenía su upgrade (ver conUpgradeSinRepetir): el pago no se
  // confirmó, así que no hubo cargo.
  upgrade_repetido: {
    titulo: "Ya habías comprado esta promoción",
    texto:
      "Va una vez por lavado y la tuya ya está pagada, así que este segundo pago no se cobró. Tus tickets están en Mi Cuenta.",
    cls: "warn",
    volverHref: "/cliente",
    volverLabel: "Volver a Mi Cuenta",
  },
  // No se sabe si el pago se hizo: lo resuelve /api/pagos/webpay/conciliar.
  en_revision: {
    titulo: "Estamos confirmando tu pago",
    texto:
      "Todavía no sabemos si el pago se hizo, así que no lo repitas. Si se hizo, tus tickets aparecen solos en Mi Cuenta en menos de una hora.",
    cls: "warn",
    volverHref: "/cliente",
    volverLabel: "Volver a Mi Cuenta",
  },
  tarjeta_guardada: {
    titulo: "Tarjeta guardada",
    texto: "Tu tarjeta quedó registrada. Se usará para la renovación automática de tu plan cuando corresponda — no se hizo ningún cobro ahora.",
    cls: "ok",
    volverHref: "/cliente",
    volverLabel: "Volver a Mi Cuenta",
  },
  tarjeta_error: {
    titulo: "No se pudo guardar la tarjeta",
    texto: "Hubo un problema confirmando la inscripción. Intenta de nuevo desde Mi Cuenta.",
    cls: "bad",
    volverHref: "/cliente",
    volverLabel: "Volver a Mi Cuenta",
  },
  // Compra de tickets guardando la tarjeta (ver /inscripcion/retorno): la
  // tarjeta quedó guardada pero el cobro no salió.
  compra_rechazada: {
    titulo: "Pago rechazado",
    texto: "Tu tarjeta quedó guardada, pero el banco rechazó el cobro. Puedes intentar de nuevo o pagar con otra tarjeta.",
    cls: "bad",
    volverHref: "/",
    volverLabel: "Volver",
  },
  compra_no_cobrada: {
    titulo: "No se hizo el cobro",
    texto: "Tu tarjeta quedó guardada, pero esta compra no se cobró. Puedes comprarla de nuevo desde Mi Cuenta.",
    cls: "warn",
    volverHref: "/cliente",
    volverLabel: "Ir a Mi Cuenta",
  },
  compra_error: {
    titulo: "No pudimos confirmar el pago",
    texto: "Tu tarjeta quedó guardada, pero no pudimos confirmar el cobro con el banco. No lo vuelvas a intentar: lo revisamos y, si se cobró, la compra queda cargada a tu patente.",
    cls: "warn",
    volverHref: "/",
    volverLabel: "Volver",
  },
  tarjeta_anulada: {
    titulo: "Inscripción cancelada",
    texto: "Cancelaste el proceso antes de completarlo. No se guardó ninguna tarjeta.",
    cls: "warn",
    volverHref: "/cliente",
    volverLabel: "Volver a Mi Cuenta",
  },
};

const ETIQUETAS: Record<string, string> = { upgrade_repetido: "SIN COBRO", en_revision: "PENDIENTE" };

// Pago opcional de una hora ya agendada (ver citaDeOrden): salga bien o mal, la
// hora sigue en pie. El texto sale del estado guardado y no del de la URL: si
// Transbank cobró y falló el registro, la orden sigue "iniciada" (la resuelve
// /api/pagos/webpay/conciliar) y no hay que decirle que pague en el local.
const PAGO_CITA: Record<string, { estado: string; titulo?: string; texto: string; sinHora?: boolean }> = {
  aprobada: { estado: "ok", texto: "Tu hora quedó pagada: no tienes que pagar nada en el local." },
  // El local la canceló mientras pagaba: la plata entró y hay que resolverlo.
  hora_cancelada: {
    estado: "revisar",
    titulo: "Recibimos tu pago, pero tu hora estaba cancelada",
    texto: "Escríbenos al WhatsApp +56 9 5796 9446 y te damos otra hora o te devolvemos la plata.",
    sinHora: true,
  },
  rechazada: { estado: "error", texto: "No se hizo el pago, pero tu hora sigue agendada: la pagas en el local." },
  anulada: { estado: "anulado", texto: "No se hizo el pago, pero tu hora sigue agendada: la pagas en el local." },
  iniciada: {
    estado: "pendiente",
    titulo: "Estamos confirmando tu pago",
    texto: "Todavía no sabemos si el pago se hizo, así que no lo repitas. Tu hora sigue agendada y en el local te decimos si quedó pagada.",
  },
};

export default async function ResultadoPage({
  searchParams,
}: {
  searchParams: Promise<{ estado?: string; buyOrder?: string; origen?: string }>;
}) {
  const { estado: estadoParam, buyOrder, origen } = await searchParams;
  // Esta página es la de todos los pagos: si falla esta consulta, se muestra igual.
  const cita = buyOrder
    ? await citaDeOrden(buyOrder).catch((error) => {
        console.error("No se pudo leer la hora de este pago", buyOrder, error);
        return null;
      })
    : null;
  // "vencido": se le acabó el tiempo en Webpay, así que no hay pago que confirmar.
  const pagoCita = cita && PAGO_CITA[cita.pago === "iniciada" && estadoParam === "vencido" ? "anulada" : cita.pago];
  const estado = pagoCita?.estado ?? (estadoParam || "error");
  const info = MENSAJES[estado] || (pagoCita ? MENSAJES.anulado : MENSAJES.error);
  // Una promoción de plan pagada desde Mi Cuenta (ver
  // @/lib/helpers/ofertasPlan) vuelve a Mi Cuenta en vez de a /pagar —
  // ver TIPOS_PROMO_CUENTA en /api/pagos/webpay/retorno, que es quien manda
  // este `origen`.
  const { volverHref, volverLabel } =
    origen === "cuenta"
      ? { volverHref: "/cliente", volverLabel: "Volver a Mi Cuenta" }
      : cita
        ? { volverHref: "/", volverLabel: "Volver al inicio" }
        : info;
  const monto = estado === "ok" && buyOrder ? await montoCompraAprobada(buyOrder) : null;

  return (
    <div className="content" style={{ maxWidth: 480 }}>
      {monto !== null && buyOrder && <CompraMetaPixel valor={monto} buyOrder={buyOrder} />}
      <VolverBoton href="/" label="Volver a Inicio" />
      <div className={`result-card ${info.cls === "ok" ? "found" : "notfound"}`}>
        <div className="result-head">
          <strong>{pagoCita?.titulo ?? info.titulo}</strong>
          <span className={`status-pill ${info.cls}`}>{ETIQUETAS[estado] ?? estado.toUpperCase()}</span>
        </div>
        {cita && pagoCita ? (
          <p>
            {pagoCita.texto}
            {!pagoCita.sinHora && (
              <>
                {" "}
                Te esperamos el <strong>{cita.dia} a las {cita.hora}</strong> en Prieto Norte 71, Temuco.
              </>
            )}
          </p>
        ) : (
          <p>{info.texto}</p>
        )}
        {buyOrder && (
          <p style={{ marginTop: 10, color: "var(--gray)", fontSize: 12.5 }}>N° de orden: {buyOrder}</p>
        )}
        <a href={volverHref} className="btn" style={{ display: "inline-block", marginTop: 16, textDecoration: "none" }}>
          {volverLabel}
        </a>
      </div>
    </div>
  );
}
