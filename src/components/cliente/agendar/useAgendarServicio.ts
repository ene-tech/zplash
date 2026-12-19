"use client";

import { useEffect, useState } from "react";
import { isValidPatente, normPlate } from "@/lib/helpers";
import { hhmmDeMinutos, type JornadaWeb } from "@/lib/agendaWeb";
import { minutosDesdeMedianoche } from "@/lib/agenda";
import { trackAgendaMeta } from "@/lib/metaPixel";
import { CELULAR_INICIAL, errorCelular } from "@/components/cliente/pagarForm/CampoCelular";
import type { TamanoVehiculo } from "@/types";

type Dia = { fecha: string; horas: string[]; jornada: JornadaWeb | null };
type Agenda = { precio: number; duracion: number; dias: Dia[] };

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
}: {
  servicioId: string;
  /** Con el adicional elegido incluido: queda en `reservada` tal como se envió. */
  nombreServicio: string;
  // null = todavía no elige el auto: no se carga nada.
  tamano: TamanoVehiculo | null;
  adicionalId?: string | null;
  auto?: { marca: string; modelo: string };
}) {
  const [agenda, setAgenda] = useState<Agenda | null>(null);
  const [cargando, setCargando] = useState(false);
  const [recarga, setRecarga] = useState(0);
  const [fecha, setFecha] = useState<string | null>(null);
  // Con su día: si la agenda nueva obliga a cambiar de día, la hora no se
  // traspasa sola al otro (el cliente reservaría un día que no eligió).
  const [elegida, setElegida] = useState<{ fecha: string; hora: string } | null>(null);
  const [patente, setPatente] = useState("");
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState(CELULAR_INICIAL);
  const [err, setErr] = useState("");
  const [enviando, setEnviando] = useState(false);
  // Código por SMS: el servidor lo manda al primer "Agendar" y devuelve un
  // comprobante firmado; el segundo envío lleva comprobante + código.
  const [comprobante, setComprobante] = useState<string | null>(null);
  const [codigo, setCodigo] = useState("");
  const [reservada, setReservada] = useState<{ servicio: string; fecha: string; hora: string; termina: string | null; precio: number } | null>(null);

  useEffect(() => {
    if (!tamano) return;
    let vigente = true;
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

  async function reservar(pedirOtro = false) {
    const p = normPlate(patente);
    if (!tamano || !fecha || !horaValida) return setErr("Elige el día y la hora.");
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
      setReservada({ servicio: nombreServicio, fecha, hora: horaValida, termina, precio: data.precio });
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
    patente,
    setPatente,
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
