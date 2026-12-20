"use client";

import { useState, type RefObject } from "react";
import { useApp } from "@/context/AppContext";
import {
  PATENTE_FORMATO_MSG,
  duracionCita as calcularDuracionCita,
  duracionServicioTamano,
  findClient,
  fmtTelefono,
  formatRut,
  formatTelefono,
  isValidPatente,
  isValidRut,
  isValidTelefono,
  normPlate,
  sumarMinutos,
  todayYMD,
  ymd,
} from "@/lib/helpers";
import { autoYTamanoDeNota, seSuperponen } from "@/lib/agenda";
import { registrarServicioAdicional } from "@/lib/logic";
import type { Cita } from "@/types";
import {
  validarRegistroServicioAdicional,
  type EstadoPagoServicioAdicional as EstadoPago,
  type MetodoPagoServicioAdicional,
} from "./validarRegistroServicioAdicional";
import { useHorasWeb } from "./useHorasWeb";
import { useServicioSeleccion } from "./useServicioSeleccion";

const ERROR_GUARDADO = "No se pudo guardar el servicio (sin conexión con el almacenamiento). Verifica tu conexión e inténtalo de nuevo.";
export const CATEGORIA_ADICIONALES = "Servicios Adicionales";
export const AJUSTES = [5000, 10000] as const;
// Duración a usar en la agenda cuando lo vendido no incluye ningún servicio
// del catálogo con duración propia (p. ej. solo un ítem personalizado).
const DURACION_DEFAULT_MINUTOS = 15;

type FormRefs = {
  patenteRef: RefObject<HTMLInputElement | null>;
  nombreRef: RefObject<HTMLInputElement | null>;
  telefonoRef: RefObject<HTMLInputElement | null>;
  emailRef: RefObject<HTMLInputElement | null>;
  vehiculoRef: RefObject<HTMLInputElement | null>;
  razonSocialRef: RefObject<HTMLInputElement | null>;
  rutRef: RefObject<HTMLInputElement | null>;
  direccionRef: RefObject<HTMLInputElement | null>;
  giroRef: RefObject<HTMLInputElement | null>;
  notasRef: RefObject<HTMLTextAreaElement | null>;
  detallePersonalizadoRef: RefObject<HTMLInputElement | null>;
};

// Toda la lógica del formulario de "Registrar servicio adicional": búsqueda
// de patente, fecha/hora de Inicio y Entrega (con auto-cálculo de Entrega
// salvo edición manual), estado y forma de pago, y el registro final
// (Cliente + Venta + Cita en un solo commit). La selección de servicios del
// catálogo vive en useServicioSeleccion y lo que el cliente agendó en la web en
// useHorasWeb (dominios propios).
export function useServiciosAdicionalesForm(refs: FormRefs) {
  const { data, ui, commit, guardando } = useApp();
  const {
    patenteRef,
    nombreRef,
    telefonoRef,
    emailRef,
    vehiculoRef,
    razonSocialRef,
    rutRef,
    direccionRef,
    giroRef,
    notasRef,
    detallePersonalizadoRef,
  } = refs;
  const [err, setErr] = useState("");
  const seleccion = useServicioSeleccion(detallePersonalizadoRef, setErr);
  const { lineas, totalListado, serviciosSeleccionados, hayDetailingSeleccionado, tamano } = seleccion;
  const web = useHorasWeb();

  const [montoAbonoTexto, setMontoAbonoTexto] = useState("");
  const [patenteBuscada, setPatenteBuscada] = useState<string | null>(null);
  const [tipoDoc, setTipoDoc] = useState<"Boleta" | "Factura">("Boleta");
  const [estadoPago, setEstadoPago] = useState<EstadoPago | null>(null);
  const [metodoPago, setMetodoPago] = useState<MetodoPagoServicioAdicional | null>(null);
  const [fechaCita, setFechaCita] = useState(todayYMD());
  const [horaCita, setHoraCita] = useState("");
  const [fechaEntregaManual, setFechaEntregaManual] = useState("");
  const [horaEntregaManual, setHoraEntregaManual] = useState("");
  // Mientras el operador no toque la Entrega a mano, se recalcula sola como
  // hora de Inicio + suma de duraciones de los servicios elegidos. En cuanto
  // la edita directamente dejamos de pisarla, aunque cambien los servicios.
  const [entregaEditadaManualmente, setEntregaEditadaManualmente] = useState(false);

  const clienteExistente = patenteBuscada ? findClient(data.clientes, patenteBuscada) || null : null;
  // Mínimo exigido para registrar el servicio con abono: 50% del total,
  // redondeado hacia arriba para no permitir que un total impar quede por
  // debajo de la mitad real (ej. total 1999 → mínimo 1000, no 999).
  const montoAbonoMinimo = Math.ceil(totalListado / 2);
  const montoAbono = Number(montoAbonoTexto || "0");
  const montoCobradoTotal = estadoPago === "pagado" ? totalListado : estadoPago === "abono50" ? montoAbono : 0;

  // La Agenda queda alimentada por este mismo registro: la duración de la
  // cita sale de las duraciones del catálogo elegido (equivalente a
  // "procedimientos" en ConsultaPro), rebajada y topada según la
  // configuración de la Agenda (ver calcularDuracionCita), con un mínimo
  // por si solo se vendieron ítems personalizados (sin duración propia).
  const duracionCatalogoTotal = calcularDuracionCita(
    serviciosSeleccionados.flatMap((id) => {
      const s = seleccion.catalogo.find((x) => x.id === id);
      return s ? [duracionServicioTamano(s, tamano)] : [];
    }),
    data.config
  );
  const duracionServicios = lineas.length > 0 ? duracionCatalogoTotal || DURACION_DEFAULT_MINUTOS : 0;

  // Hora web que se está cobrando: la que eligió el operador o, si llenó el
  // formulario a mano, la que esta patente ya tiene tomada a esa hora. Se cobra
  // sobre esa misma cita: una nueva chocaría con ella o quedaría repetida.
  const horasPorCobrar = web.horas && web.horas !== "error" ? web.horas.porCobrar : [];
  const inicioElegido = Date.parse(`${fechaCita}T${horaCita}:00`);
  const citaWeb =
    web.elegida ??
    horasPorCobrar.find((c) => {
      const inicio = Date.parse(c.fechaHora);
      return seSuperponen(inicioElegido, inicioElegido + duracionServicios * 60_000, inicio, inicio + c.duracionMinutos * 60_000);
    });
  const duracionCita = Math.max(duracionServicios, citaWeb?.duracionMinutos ?? 0);
  const horarioConfigurado = data.horariosAgenda.length > 0;
  const citasDelDiaCita = data.citas.filter((c) => c.fechaHora.slice(0, 10) === fechaCita);

  // Entrega sugerida = Inicio + duración de lo seleccionado. Se recalcula sola
  // hasta que el operador edite el campo de Entrega directamente.
  const entregaSugerida = horaCita ? sumarMinutos(fechaCita, horaCita, duracionCita) : { fecha: "", hora: "" };
  const fechaEntregaCampo = entregaEditadaManualmente ? fechaEntregaManual : entregaSugerida.fecha;
  const horaEntregaCampo = entregaEditadaManualmente ? horaEntregaManual : entregaSugerida.hora;

  // El RUT manda: al salir del campo se busca en la ficha de Empresas; si ya
  // existe una con ese RUT se traen sus datos en vez de tipearlos de nuevo.
  // Si no existe, registrar() la crea con este cliente como contacto.
  const onRutBlur = () => {
    const rutRaw = rutRef.current?.value.trim() || "";
    if (!isValidRut(rutRaw)) return;
    const rutFormateado = formatRut(rutRaw);
    if (rutRef.current) rutRef.current.value = rutFormateado;
    const empresa = data.empresas.find((e) => formatRut(e.rut) === rutFormateado);
    if (!empresa) return;
    if (razonSocialRef.current) razonSocialRef.current.value = empresa.razonSocial;
    if (direccionRef.current) direccionRef.current.value = empresa.direccion || "";
    if (giroRef.current) giroRef.current.value = empresa.giro || "";
  };

  const onTelefonoBlur = () => {
    const raw = telefonoRef.current?.value.trim() || "";
    if (!raw || !telefonoRef.current) return;
    telefonoRef.current.value = fmtTelefono(raw);
  };

  const resetFormulario = () => {
    seleccion.resetSeleccion();
    web.limpiar();
    setEstadoPago(null);
    setMontoAbonoTexto("");
    setMetodoPago(null);
    setFechaCita(todayYMD());
    setHoraCita("");
    setFechaEntregaManual("");
    setHoraEntregaManual("");
    setEntregaEditadaManualmente(false);
  };

  const buscarPatente = () => {
    const patente = normPlate(patenteRef.current?.value || "");
    if (!patente) {
      setErr("Ingresa una patente");
      return;
    }
    if (!isValidPatente(patente)) {
      setErr(PATENTE_FORMATO_MSG);
      return;
    }
    const cliente = findClient(data.clientes, patente);
    if (cliente?.nonGrato) {
      setErr("Cliente non grato: no se le puede vender ni dar ingreso");
      return;
    }
    setErr("");
    setPatenteBuscada(patente);
    setTipoDoc(cliente?.tipoDocumento === "Factura" ? "Factura" : "Boleta");
    resetFormulario();
    web.consultar(patente);
  };

  // Carga lo que el cliente agendó en la web. Nombre, teléfono y vehículo solo
  // si faltan: manda lo de la ficha y lo que ya escribió el operador.
  const cobrarHoraWeb = (cita: Cita) => {
    web.setElegida(cita);
    const { auto, tamano: tamanoAgendado } = autoYTamanoDeNota(cita.notas);
    if (tamanoAgendado) seleccion.cargarReserva(cita.servicioIds, tamanoAgendado);
    const inicio = new Date(cita.fechaHora);
    setFechaCita(ymd(inicio));
    setHoraCita(inicio.toTimeString().slice(0, 5));
    if (nombreRef.current && !nombreRef.current.value.trim()) nombreRef.current.value = cita.nombre;
    if (vehiculoRef.current && !vehiculoRef.current.value.trim()) vehiculoRef.current.value = auto;
    if (telefonoRef.current && cita.telefono && !isValidTelefono(telefonoRef.current.value)) {
      telefonoRef.current.value = fmtTelefono(cita.telefono);
    }
    setErr("");
  };

  const cambiarPatente = () => {
    setPatenteBuscada(null);
    resetFormulario();
    setErr("");
  };

  const registrar = async () => {
    if (!patenteBuscada || guardando) return;
    const nombre = (nombreRef.current?.value.trim() || "").toUpperCase();
    const telefonoValor = telefonoRef.current?.value.trim() || "";
    const emailValor = emailRef.current?.value.trim() || "";
    const vehiculoValor = vehiculoRef.current?.value.trim() || "";
    const razonSocialValor = tipoDoc === "Factura" ? razonSocialRef.current?.value.trim() || "" : "";
    const rutRawValor = tipoDoc === "Factura" ? rutRef.current?.value.trim() || "" : "";
    const direccionValor = tipoDoc === "Factura" ? direccionRef.current?.value.trim() || "" : "";
    const giroValor = tipoDoc === "Factura" ? giroRef.current?.value.trim() || "" : "";

    const resultado = validarRegistroServicioAdicional({
      lineasCount: lineas.length,
      hayDetailingSeleccionado,
      tamanoElegido: tamano !== null,
      nombre,
      telefonoValor,
      emailValor,
      vehiculoValor,
      estadoPago,
      montoAbono,
      montoAbonoMinimo,
      totalListado,
      metodoPago,
      horarioConfigurado,
      horaCita,
      fechaCita,
      duracionCita,
      horariosAgenda: data.horariosAgenda,
      bloqueosAgenda: data.bloqueosAgenda,
      citasDelDiaCita,
      citaWeb,
      tipoDoc,
      razonSocialValor,
      rutRawValor,
      direccionValor,
      giroValor,
    });
    if (!resultado.ok) {
      setErr(resultado.error);
      return;
    }

    setErr("");
    const notas = notasRef.current?.value.trim() || "";

    const patch = registrarServicioAdicional(data, {
      existente: clienteExistente,
      patente: patenteBuscada,
      nombre,
      telefono: formatTelefono(telefonoValor),
      email: emailValor,
      vehiculo: vehiculoValor,
      tipoDoc,
      razonSocial: razonSocialValor,
      rut: resultado.rut,
      direccion: direccionValor,
      giro: giroValor,
      notas,
      horaEntrega: horaEntregaCampo || "",
      fechaEntrega: horaEntregaCampo ? fechaEntregaCampo || fechaCita : "",
      lineas,
      serviciosSeleccionados,
      totalListado,
      // ya validados no-null por validarRegistroServicioAdicional arriba
      metodoPago: metodoPago!,
      estadoPago: estadoPago!,
      montoCobradoTotal,
      horaCita,
      fechaCita,
      duracionCita,
      citaWeb,
      creadoPor: ui.perfilActual?.nombre || "",
    });

    const ok = await commit(patch);
    if (!ok) {
      setErr(ERROR_GUARDADO);
      return;
    }
    if (patenteRef.current) patenteRef.current.value = "";
    setPatenteBuscada(null);
    setTipoDoc("Boleta");
    resetFormulario();
  };

  return {
    data,
    err,
    setErr,
    clienteExistente,
    seleccion,
    montoAbonoMinimo,
    montoAbonoTexto,
    setMontoAbonoTexto,
    montoCobradoTotal,
    patenteBuscada,
    tipoDoc,
    setTipoDoc,
    estadoPago,
    setEstadoPago,
    metodoPago,
    setMetodoPago,
    fechaCita,
    setFechaCita,
    horaCita,
    setHoraCita,
    fechaEntregaCampo,
    horaEntregaCampo,
    setFechaEntregaManual,
    setHoraEntregaManual,
    setEntregaEditadaManualmente,
    entregaEditadaManualmente,
    duracionCita,
    horarioConfigurado,
    horasWeb: web.horas,
    citaWeb,
    cobrarHoraWeb,
    buscarPatente,
    cambiarPatente,
    registrar,
    guardando,
    onRutBlur,
    onTelefonoBlur,
  };
}
