"use client";

import { useRef, useState, type RefObject } from "react";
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

// Recargar, porque si alcanzó a crear la ficha de un cliente nuevo este panel no
// la conoce, y al reintentar choca con ella.
const ERROR_GUARDADO =
  "No se pudo guardar el servicio (sin conexión con el almacenamiento). Verifica tu conexión e inténtalo de nuevo. Si vuelve a fallar, recarga la página.";
const CAMBIO_EN_LA_WEB = "Cambió lo que esta patente agendó o pagó en la web. Revisa el aviso de arriba y vuelve a registrar.";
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
  const { data, ui, commit, guardando: guardandoDatos } = useApp();
  const [revisando, setRevisando] = useState(false);
  const guardando = guardandoDatos || revisando;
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
  const { lineas, totalListado, serviciosSeleccionados, tamano } = seleccion;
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
  // formulario a mano, la que esta patente ya tiene tomada a esa hora por el
  // mismo servicio. Se cobra sobre esa misma cita: una nueva chocaría con ella.
  const inicioElegido = Date.parse(`${fechaCita}T${horaCita}:00`);
  const citaWeb =
    web.elegida ??
    web.horas.porCobrar.find((c) => {
      const inicio = Date.parse(c.fechaHora);
      return (
        c.servicioIds.some((id) => serviciosSeleccionados.includes(id)) &&
        seSuperponen(inicioElegido, inicioElegido + duracionServicios * 60_000, inicio, inicio + c.duracionMinutos * 60_000)
      );
    });
  const duracionCita = Math.max(duracionServicios, citaWeb?.duracionMinutos ?? 0);
  const horarioConfigurado = data.horariosAgenda.length > 0;
  // Las de esta patente en la web se suman aparte: el panel puede no conocerlas.
  const citasDelDiaCita = [...data.citas, ...web.horas.pagadas.map((p) => p.cita), ...web.horas.porCobrar].filter(
    (c) => c.fechaHora.slice(0, 10) === fechaCita
  );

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

  // La Entrega vuelve a calcularse sola: la editada a mano era para otra hora.
  const ponerInicio = (fecha: string, hora: string) => {
    setFechaCita(fecha);
    setHoraCita(hora);
    setFechaEntregaManual("");
    setHoraEntregaManual("");
    setEntregaEditadaManualmente(false);
  };

  // Datos del cliente que puso la reserva y no el operador. Al soltarla se
  // sacan: pudo agendarla otra persona con la patente mal escrita.
  const prestados = useRef<{ campo: HTMLInputElement; antes: string; puesto: string }[]>([]);
  const prestar = (campo: HTMLInputElement | null, puesto: string) => {
    if (!campo) return;
    prestados.current.push({ campo, antes: campo.value, puesto });
    campo.value = puesto;
  };
  const devolverPrestados = () => {
    for (const { campo, antes, puesto } of prestados.current) if (campo.value === puesto) campo.value = antes;
    prestados.current = [];
  };

  const soltarHoraWeb = () => {
    web.setElegidaId(null);
    devolverPrestados();
    seleccion.resetSeleccion();
    ponerInicio(todayYMD(), "");
  };

  const resetFormulario = () => {
    soltarHoraWeb();
    web.limpiar();
    setEstadoPago(null);
    setMontoAbonoTexto("");
    setMetodoPago(null);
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
    web.setElegidaId(cita.id);
    devolverPrestados();
    const { auto, tamano: tamanoAgendado } = autoYTamanoDeNota(cita.notas);
    seleccion.cargarReserva(cita.servicioIds, tamanoAgendado);
    const inicio = new Date(cita.fechaHora);
    ponerInicio(ymd(inicio), inicio.toTimeString().slice(0, 5));
    if (!nombreRef.current?.value.trim()) prestar(nombreRef.current, cita.nombre);
    if (!vehiculoRef.current?.value.trim()) prestar(vehiculoRef.current, auto);
    if (cita.telefono && !isValidTelefono(telefonoRef.current?.value ?? "")) {
      prestar(telefonoRef.current, fmtTelefono(cita.telefono));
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
      hayServicioDeCatalogo: serviciosSeleccionados.length > 0,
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

    // Desde que se buscó la patente el cliente pudo pagar en la web, cancelar o
    // agendar. Si lo que hay ya no es lo que el operador tiene a la vista, se le
    // muestra antes de cobrar.
    setRevisando(true);
    const alDia = await web.consultar(patenteBuscada);
    setRevisando(false);
    if (!alDia) return;
    if (alDia === "error" || JSON.stringify(alDia) !== JSON.stringify(web.horas)) {
      setErr(alDia === "error" ? ERROR_GUARDADO : CAMBIO_EN_LA_WEB);
      return;
    }

    const ok = await commit((actual) =>
      registrarServicioAdicional(actual, {
        existente: findClient(actual.clientes, patenteBuscada) ?? null,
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
      })
    );
    if (!ok) {
      setErr(ERROR_GUARDADO);
      // La hora se guarda antes que la venta: si se cortó entremedio, que el
      // operador la vea como quedó.
      web.consultar(patenteBuscada);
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
    errorHorasWeb: web.error,
    citaWeb,
    cobrarHoraWeb,
    soltarHoraWeb,
    buscarPatente,
    cambiarPatente,
    registrar,
    guardando,
    onRutBlur,
    onTelefonoBlur,
  };
}
