"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { formatTelefono, isValidPatente, normPlate } from "@/lib/helpers";
import { hhmmDeMinutos, type JornadaWeb } from "@/lib/agendaWeb";
import { minutosDesdeMedianoche } from "@/lib/agenda";
import { trackAgendaMeta } from "@/lib/metaPixel";
import { CELULAR_INICIAL, errorCelular } from "@/components/cliente/pagarForm/CampoCelular";
import { useSesionCliente } from "@/hooks/useSesionCliente";
import { enAppNativa } from "@/lib/appNativa";
import type { SesionCliente } from "@/lib/sesionCliente";
import type { TamanoVehiculo } from "@/types";

type Dia = { fecha: string; horas: string[]; jornada: JornadaWeb | null };
type Agenda = { precio: number; duracion: number; dias: Dia[] };

const sinCambios = () => () => {};

/**
 * Agenda de un servicio adicional en la web: carga las horas libres y reserva.
 * Sin pago desde el 18-dic-2026 (decisión del usuario): se cobra en el local.
 * Las horas vienen de la misma Agenda del mesón (ver /api/pagos/agenda) y se
 * vuelven a validar al reservar (/api/agenda/reservar).
 */
export function useAgendarServicio({
  servicioId,
  nombreServicio,
  tamano,
  adicionalId = null,
  auto,
  patenteInicial,
}: {
  servicioId: string;
  /** Con los adicionales elegidos incluidos: queda en `reservada` tal como se envió. */
  nombreServicio: string;
  // null = todavía no elige el auto: no se carga nada.
  tamano: TamanoVehiculo | null;
  /** Ids separados por coma si son más de uno (ver conjuntoParaAgendar). */
  adicionalId?: string | null;
  auto?: { marca: string; modelo: string };
  /** Viene en la URL: solo cuenta si es un auto de su cuenta. */
  patenteInicial?: string;
}) {
  const [agenda, setAgenda] = useState<Agenda | null>(null);
  const [cargando, setCargando] = useState(false);
  const [recarga, setRecarga] = useState(0);
  const [fecha, setFecha] = useState<string | null>(null);
  // Con su día: si la agenda nueva obliga a cambiar de día, la hora no se
  // traspasa sola al otro (el cliente reservaría un día que no eligió).
  const [elegida, setElegida] = useState<{ fecha: string; hora: string } | null>(null);
  // "actual" entra a su cuenta y reserva con sus datos; "nuevo" los escribe y
  // confirma el celular por SMS. null = todavía no elige.
  const [tipo, setTipo] = useState<"actual" | "nuevo" | null>(null);
  const { sesion, refrescar } = useSesionCliente();
  const nativa = useSyncExternalStore(sinCambios, enAppNativa, () => false);
  const [patente, setPatente] = useState("");
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState(CELULAR_INICIAL);
  const [err, setErr] = useState("");
  const [enviando, setEnviando] = useState(false);
  // Código por SMS: el servidor lo manda al primer "Agendar" y devuelve un
  // comprobante firmado; el segundo envío lleva comprobante + código.
  const [comprobante, setComprobante] = useState<string | null>(null);
  const [codigo, setCodigo] = useState("");
  const [reservada, setReservada] = useState<{
    servicio: string;
    fecha: string;
    hora: string;
    termina: string | null;
    precio: number;
    /** Lo que cuesta si la deja pagada online (ver PagarOnline). */
    precioOnline: number;
    tokenPago: string;
  } | null>(null);

  // Con más de un auto y sin venir elegido, elige el cliente: adivinar
  // agendaría el equivocado.
  const patenteConocida = (cuenta: SesionCliente | null) =>
    (cuenta?.vehiculos.find((v) => v.patente === patenteInicial) ?? (cuenta?.vehiculos.length === 1 ? cuenta.vehiculos[0] : null))?.patente;

  function llenarDatos(cuenta: SesionCliente | null) {
    setPatente(patenteConocida(cuenta) ?? "");
    setNombre(cuenta?.nombre ?? "");
    setTelefono(formatTelefono(cuenta?.telefono) || CELULAR_INICIAL);
    setComprobante(null);
  }

  // Ya venía con su sesión abierta, o acaba de ingresar. Si la sesión carga
  // tarde y ya eligió "Soy nuevo", no se le pisa lo que escribió.
  const [sesionCargada, setSesionCargada] = useState<SesionCliente | null>(null);
  if (sesion && sesion !== sesionCargada && tipo !== "nuevo") {
    setSesionCargada(sesion);
    setTipo("actual");
    llenarDatos(sesion);
  }

  useEffect(() => {
    if (!tamano) return;
    let vigente = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- el "cargando" parte junto con la consulta
    setCargando(true);
    fetch(`/api/pagos/agenda?servicio=${encodeURIComponent(servicioId)}&tamano=${tamano}${adicionalId ? `&adicional=${encodeURIComponent(adicionalId)}` : ""}`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json();
        if (!vigente) return;
        if (!res.ok) {
          setErr(data.error || "No pudimos cargar la agenda");
          setAgenda(null);
          return;
        }
        setErr("");
        setAgenda(data);
        // Si el día elegido ya no tiene horas, se vuelve a elegir.
        setFecha((f) => (f && data.dias.some((d: Dia) => d.fecha === f) ? f : (data.dias[0]?.fecha ?? null)));
      })
      .catch(() => {
        if (!vigente) return;
        // Sin la agenda nueva, la anterior tendría otro precio y otra duración.
        setAgenda(null);
        setErr("Sin conexión. Intenta de nuevo.");
      })
      .finally(() => vigente && setCargando(false));
    return () => {
      vigente = false;
    };
  }, [servicioId, tamano, adicionalId, recarga]);

  const dia = agenda?.dias.find((d) => d.fecha === fecha);
  const horaValida = elegida && elegida.fecha === fecha && dia?.horas.includes(elegida.hora) ? elegida.hora : null;
  const termina = horaValida && agenda ? hhmmDeMinutos(minutosDesdeMedianoche(horaValida) + agenda.duracion) : null;

  const autosCuenta = tipo === "actual" ? (sesion?.vehiculos.map((v) => v.patente) ?? []) : [];
  // Mismo criterio que confirmadoPorCuenta en /api/agenda/reservar, que es quien decide.
  // Mientras no elige entre sus autos tampoco se le anuncia un SMS que no va a llegar.
  const sinCodigo = autosCuenta.some((p) => !patente || p === normPlate(patente)) && formatTelefono(telefono) === formatTelefono(sesion?.telefono);

  // En la app ya ingresó: no se le piden sus datos ni la patente que ya eligió
  // en Comprar (pedidos del dueño, 20-dic-2026).
  const sinDatos = nativa && tipo === "actual" && !!sesion;
  const conocida = sinDatos ? patenteConocida(sesion) : null;
  // Una que el servidor rechaza (moto, auto sin patente) no se fija: tiene que poder poner otra.
  const patenteFija = conocida && isValidPatente(normPlate(conocida)) ? conocida : null;

  async function reservar(pedirOtro = false) {
    const p = normPlate(patente);
    if (!tamano || !fecha || !horaValida) return setErr("Elige el día y la hora.");
    if (!p) return setErr("Falta la patente de tu auto.");
    if (!isValidPatente(p)) return setErr("Patente inválida. Ej: AB1234 o ABCD12.");
    if (nombre.trim().length < 2) return setErr("Ingresa tu nombre.");
    const errTel = errorCelular(telefono);
    if (errTel) return setErr(errTel);
    const conCodigo = !!comprobante && !pedirOtro;
    if (conCodigo && !/^\d{6}$/.test(codigo.trim())) return setErr("Ingresa el código de 6 dígitos que te llegó por SMS.");
    setErr("");
    setEnviando(true);
    try {
      const res = await fetch("/api/agenda/reservar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patente: p,
          telefono,
          nombre: nombre.trim(),
          servicioId,
          ...(adicionalId ? { adicionalId } : {}),
          tamano,
          ...(auto ? { marca: auto.marca, modelo: auto.modelo } : {}),
          fecha,
          hora: horaValida,
          ...(conCodigo ? { comprobante, codigo: codigo.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErr(data.error || "No se pudo agendar");
        // Hora tomada por otro: se recarga la agenda para elegir otra.
        if (res.status === 409 && data.error?.startsWith("Esa hora")) {
          setElegida(null);
          setRecarga((n) => n + 1);
        }
        // El código sigue sirviendo si solo se ocupó la hora (vale 10 minutos
        // para ese celular): se pide otro solo si venció.
        if (data.error?.startsWith("El código venció")) setComprobante(null);
        return;
      }
      if (data.codigoEnviado) {
        setComprobante(data.comprobante);
        setCodigo("");
        return;
      }
      trackAgendaMeta(data.citaId);
      setReservada({
        servicio: nombreServicio,
        fecha,
        hora: horaValida,
        termina,
        precio: data.precio,
        precioOnline: data.precioOnline,
        tokenPago: data.tokenPago,
      });
    } catch {
      setErr("Sin conexión. Intenta de nuevo.");
    } finally {
      setEnviando(false);
    }
  }

  return {
    agenda,
    cargando,
    recargar: () => setRecarga((n) => n + 1),
    fecha,
    elegirDia: (f: string) => {
      setFecha(f);
      setElegida(null);
    },
    dia,
    elegida,
    setElegida,
    horaValida,
    termina,
    tipo,
    cambiarTipo: (t: "actual" | "nuevo") => {
      if (t === tipo) return;
      setTipo(t);
      setErr("");
      llenarDatos(t === "actual" ? (sesion ?? null) : null);
    },
    /** Cuenta con la que se reserva; null si es cliente nuevo o falta ingresar. */
    cuenta: tipo === "actual" ? (sesion ?? null) : null,
    sinDatos,
    /** Patente que ya se sabe y no se pregunta; null si hay que elegirla. */
    patenteFija,
    alIngresar: refrescar,
    autosCuenta,
    sinCodigo,
    patente,
    cambiarPatente: (p: string) => {
      setPatente(p);
      // De vuelta a un auto de su cuenta: el código que pidió para otro ya no hace falta.
      if (autosCuenta.includes(p)) setComprobante(null);
    },
    nombre,
    setNombre,
    telefono,
    cambiarTelefono: (v: string) => {
      setTelefono(v);
      // El código es de ese celular: con otro número hay que pedir uno nuevo.
      setComprobante(null);
    },
    comprobante,
    codigo,
    setCodigo,
    err,
    setErr,
    enviando,
    reservar,
    reservada,
  };
}

export type AgendaServicio = ReturnType<typeof useAgendarServicio>;
