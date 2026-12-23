"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { isValidEmail, isValidPatente, normPlate, type PlanOneclick } from "@/lib/helpers";
import { redirigirAInscripcionOneclick, redirigirAWebpay } from "@/lib/webpayClient";
import { CELULAR_INICIAL, errorCelular } from "./CampoCelular";

export interface EstadoPlan {
  encontrado: boolean;
  nombre?: string;
  plan?: string;
  vencimiento?: string | null;
  estado?: { label: string; cls: "ok" | "warn" | "bad"; diasRestantes?: number };
  // Cuánto le está descontando un cupón vigente de esta patente al precio del
  // plan (0/undefined = ninguno) — ya viene restado de `precioPrimerCobroAuto`,
  // esto es solo para poder explicarlo en pantalla.
  descuentoCupon?: number;
  // Solo para el precio de la renovación automática (Oneclick), que respeta
  // el heredado sin depender del plazo de atraso.
  precioPlanHeredado?: number | null;
  // Precio del PRIMER cobro de la renovación automática cuando sale más
  // barato que el mensual: promoción de reactivación (ver
  // promoPrimerCobroOneclick) y/o cupón de descuento de la patente. Es lo que
  // va a cobrar la inscripción de tarjeta, resuelto por /api/pagos/estado con
  // los mismos helpers que cobran /api/pagos/oneclick/inscripcion/retorno.
  // undefined = paga el precio de siempre de la renovación automática.
  precioPrimerCobroAuto?: number;
  // Le queda el lavado full túnel gratis por inscribir la tarjeta estando
  // vencido (una sola vez por cliente).
  ticketReactivacion?: boolean;
  // Lo mismo que precioPrimerCobroAuto, para la opción Plan X3 (solo cupón).
  precioPrimerCobroX3?: number;
  // Sigue en el ilimitado viejo y no ha aceptado pasar al X5: el botón tiene
  // que decirle que lo que contrata es el X5, no "renovar su plan" (ver
  // requiereValidacionX5).
  requiereValidacionX5?: boolean;
}

// El plan NO está acá: solo se paga inscribiendo la tarjeta (ver
// activarAutomatica), nunca por Webpay.
export type TipoPago = "servicio" | "lavado_unico" | "aspirado" | "promo_2_lavados" | "promo_5_lavados";
export type AccionServicio = { id: string; nombre: string; precio: number };

// Datos de boleta/factura que junta PagoUnicoCard antes de cobrar (ver
// mismo esquema de columnas ya usado por pagosWebpayItems para Pack
// Empresa): si tipoDocumento es "Boleta" no lleva los demás campos.
export interface DatosDocumento {
  tipoDocumento: "Boleta" | "Factura";
  razonSocial?: string;
  rut?: string;
  direccion?: string;
  giro?: string;
  email?: string;
}

// Lógica de la pantalla pública "Pagar en ZPlash": buscar el estado del plan
// por patente, pagar por Webpay los ítems sueltos (servicio/lavado único/
// aspirado) y activar la renovación automática (Oneclick), que es la única
// forma de contratar o renovar el plan.
export function usePagarForm() {
  const params = useSearchParams();
  const item = params.get("item");
  // ?patente= la manda el bot de WhatsApp en el link de "quiero contratar el
  // plan" (ver textoContratarPlan en @/lib/whatsapp/router): llega con la
  // patente del cliente ya enlazado, para que no tenga que tipearla en el
  // teléfono. Se valida igual que cualquier input — el parámetro viene de la
  // URL y lo puede editar cualquiera, así que una patente mala se descarta y
  // el campo queda vacío en vez de arrancar con basura.
  const [patente, setPatente] = useState(() => {
    const p = normPlate(params.get("patente") || "");
    return isValidPatente(p) ? p : "";
  });
  const [buscando, setBuscando] = useState(false);
  const [err, setErr] = useState("");
  const [resultado, setResultado] = useState<EstadoPlan | null>(null);
  const [pagando, setPagando] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [telefono, setTelefono] = useState(CELULAR_INICIAL);
  const [inscribiendo, setInscribiendo] = useState(false);
  const [accionServicio, setAccionServicio] = useState<AccionServicio | null>(null);

  // ?item=plan(_x3)&patente=XXX es el link de los SMS y correos de plan
  // ({{linkPago}}, {{linkPlanX3}}) y del bot: llega con la patente ya buscada
  // y el plan elegido (ver ResultadoBusqueda), así el cliente solo completa
  // su correo y su celular.
  useEffect(() => {
    if ((item === "plan" || item === "plan_x3") && patente) buscar();
    // Solo al abrir el link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function buscar() {
    const p = normPlate(patente);
    if (!isValidPatente(p)) {
      setErr("Patente inválida. Ej: AB1234 o ABCD12.");
      return;
    }
    setErr("");
    setBuscando(true);
    setResultado(null);
    try {
      const res = await fetch(`/api/pagos/estado?patente=${encodeURIComponent(p)}`);
      const data = await res.json();
      if (!res.ok) {
        setErr(data.error || "No se pudo consultar el estado");
        return;
      }
      setResultado(data);
    } catch {
      setErr("Sin conexión. Intenta de nuevo.");
    } finally {
      setBuscando(false);
    }
  }

  async function pagar(tipo: TipoPago, servicioId?: string, key?: string, datosDocumento?: DatosDocumento) {
    const p = normPlate(patente);
    if (!isValidPatente(p)) {
      setErr("Patente inválida. Ej: AB1234 o ABCD12.");
      return;
    }
    const errTel = errorCelular(telefono);
    if (errTel) {
      setErr(errTel);
      return;
    }
    setErr("");
    setPagando(key || tipo);
    try {
      const res = await fetch("/api/pagos/webpay/crear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patente: p, telefono, items: [{ tipo, servicioId, ...datosDocumento }] }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErr(data.error || "No se pudo iniciar el pago");
        setPagando(null);
        return;
      }
      redirigirAWebpay(data.url, data.token);
    } catch {
      setErr("Sin conexión. Intenta de nuevo.");
      setPagando(null);
    }
  }

  // Lavado o pack con la casilla "guardar mi tarjeta": en vez de Webpay se
  // inscribe la tarjeta en Oneclick (solo para compras, sin plan) y el retorno
  // cobra esta compra (ver /api/pagos/oneclick/inscribir, `compra`). Si la
  // patente ya tiene una tarjeta guardada, se paga por Webpay como siempre:
  // desde /pagar no se puede reemplazar una tarjeta ajena.
  async function pagarGuardandoTarjeta(tipo: "lavado_unico" | "promo_2_lavados" | "promo_5_lavados", correo: string) {
    const p = normPlate(patente);
    if (!isValidPatente(p)) {
      setErr("Patente inválida. Ej: AB1234 o ABCD12.");
      return;
    }
    if (!isValidEmail(correo.trim())) {
      setErr("Escribe tu correo para guardar la tarjeta.");
      return;
    }
    const errTel = errorCelular(telefono);
    if (errTel) {
      setErr(errTel);
      return;
    }
    setErr("");
    setPagando(tipo);
    try {
      const res = await fetch("/api/pagos/oneclick/inscribir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patente: p, email: correo.trim(), telefono, compra: tipo, operador: params.get("op") || undefined }),
      });
      const data = await res.json();
      if (res.status === 409 && data.usarWebpay) {
        await pagar(tipo, undefined, undefined, { tipoDocumento: "Boleta" });
        return;
      }
      if (!res.ok) {
        setErr(data.error || "No se pudo iniciar el pago");
        setPagando(null);
        return;
      }
      redirigirAInscripcionOneclick(data.url, data.token, true);
    } catch {
      setErr("Sin conexión. Intenta de nuevo.");
      setPagando(null);
    }
  }

  function elegirServicio(id: string, nombre: string, precio: number) {
    setErr("");
    setAccionServicio({ id, nombre, precio });
  }

  function cancelarServicio() {
    setAccionServicio(null);
  }

  function confirmarServicio(datosDocumento: DatosDocumento) {
    if (!accionServicio) return;
    const { id } = accionServicio;
    setAccionServicio(null);
    pagar("servicio", id, id, datosDocumento);
  }

  async function activarAutomatica(plan: PlanOneclick) {
    const p = normPlate(patente);
    if (!isValidPatente(p)) {
      setErr("Patente inválida. Ej: AB1234 o ABCD12.");
      return;
    }
    if (!isValidEmail(email)) {
      setErr("Email inválido.");
      return;
    }
    const errTel = errorCelular(telefono);
    if (errTel) {
      setErr(errTel);
      return;
    }
    setErr("");
    setInscribiendo(true);
    try {
      const res = await fetch("/api/pagos/oneclick/inscribir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // op: perfil que mostró el QR del mesón (ver QrPlanConTarjeta); el
        // servidor lo valida contra los perfiles, acá viaja tal cual.
        body: JSON.stringify({ patente: p, email, telefono, plan, operador: params.get("op") || undefined }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErr(data.error || "No se pudo iniciar la inscripción");
        setInscribiendo(false);
        return;
      }
      redirigirAInscripcionOneclick(data.url, data.token, true);
    } catch {
      setErr("Sin conexión. Intenta de nuevo.");
      setInscribiendo(false);
    }
  }

  return {
    item,
    patente,
    setPatente,
    buscando,
    err,
    resultado,
    pagando,
    email,
    setEmail,
    telefono,
    setTelefono,
    inscribiendo,
    accionServicio,
    buscar,
    pagar,
    pagarGuardandoTarjeta,
    elegirServicio,
    cancelarServicio,
    confirmarServicio,
    activarAutomatica,
  };
}
