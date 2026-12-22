"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  Car,
  AlertCircle,
  BookOpen,
  CheckCircle2,
  CreditCard,
  IdCard,
  MessageSquare,
  Phone,
  Receipt,
  ShieldCheck,
  Ticket,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAppData, useAppUi } from "@/context/AppContext";
import {
  anularSuscripcion,
  cobrarSuscripcionManual,
  enviarCuponAlCliente,
  fusionarClientes,
  obtenerDetallePagosVentas,
  obtenerComprobanteReembolso,
  obtenerLibroComentarios,
  obtenerSuscripcionOneclick,
  reactivarSuscripcionOneclick,
  reembolsarVenta,
  reenviarComprobanteReembolsoPorCorreo,
  suspenderSuscripcionOneclick,
} from "@/lib/serverActions";
import type { DetallePagoVenta, SuscripcionOneclickInfo } from "@/lib/dataAccess";
import type { CanalEnvioCupon } from "@/lib/serverActions/cupones";
import {
  beneficioCupon,
  CREADO_POR_REEMBOLSO,
  puedeEnviarDocumentosCliente,
  cuponDescuentoDePatente,
  cuponesVigentesDeCliente,
  ticketsVencidosDeCliente,
  detalleCupon,
  fmtCaducidad,
  fmtCLP,
  fmtDate,
  fmtFecha,
  fmtVencimiento,
  formatTelefono,
  isValidTelefono,
  MODULOS_BORRAN_CUPONES,
  periodoPlan,
  sigueVigenteHoy,
  tieneAlgunoDe,
  visitasDesdeContratacion,
  visitasPeriodoPlan,
  TIPO_VENTA_REEMBOLSO,
  TIPOS_VENTA_PLAN,
  visitasUltimos30Dias,
} from "@/lib/helpers";
import { desgloseVenta, indexarCuponesPorCodigo } from "@/lib/helpers/desgloseVenta";
import { referidosDePatente } from "@/lib/referidos";
import { DIAS_VENTANA_NIVEL, estadoNivel, fichasDeLaCuenta } from "@/lib/helpers/niveles";
import NivelBadge from "@/components/NivelBadge";
import { TIPO_LIBRO_LABELS, type Cliente, type Cupon, type LibroComentario, type Venta } from "@/types";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { RecorridoCliente } from "@/components/modals/RecorridoCliente";
import CambiosContactoCliente from "@/components/CambiosContactoCliente";
import AdjuntosCliente from "@/components/AdjuntosCliente";
import GenerarCuponesForm from "@/components/tabs/ventaEmpresa/GenerarCuponesForm";
import CrearDescuentoForm from "@/components/tabs/ventaEmpresa/CrearDescuentoForm";
import { useGenerarCupones } from "@/components/tabs/ventaEmpresa/useGenerarCupones";
import { useCrearDescuento } from "@/components/tabs/ventaEmpresa/useCrearDescuento";

const ENVIOS_CUPON: { canal: CanalEnvioCupon; label: string }[] = [
  { canal: "whatsapp", label: "WhatsApp" },
  { canal: "correo", label: "Correo" },
  { canal: "sms", label: "SMS" },
];

export default function ClienteInfoModal({ data: c }: { data: Cliente }) {
  const { data: appData, commit, aplicarLocal, patchUi, loadingHistorial } = useAppData();
  // `c` es la copia con la que se abrió el modal; lo que se edita desde acá se
  // lee de la fila viva de appData, que `commit` actualiza en el acto (así el
  // check queda marcado apenas se aprieta, sin cerrar y reabrir la ficha).
  const cliente = appData.clientes.find((x) => x.id === c.id) ?? c;
  const { inicio: inicioPeriodo, fin } = periodoPlan(c);
  // `fin` es exclusivo (inicio del ciclo siguiente); el período se muestra
  // hasta el día anterior, que es el que el cliente ve como vencimiento.
  const finPeriodo = new Date(fin);
  finPeriodo.setDate(finPeriodo.getDate() - 1);
  const visitasPeriodo = visitasPeriodoPlan(appData.ingresos, c);
  const tienePlan = !!c.vencimiento;
  const visitasPlan = tienePlan ? visitasDesdeContratacion(appData.ingresos, c) : visitasUltimos30Dias(appData.ingresos, c.id);
  // El descuento que se le aplica solo con leer la patente — mismo criterio que
  // usa el cobro (ver cuponDescuentoDePatente). Se cae al canal "web" cuando no
  // hay uno cobrable en el mesón: la ficha informa, no cobra, y un descuento
  // que el cliente sí tiene (aunque sea solo por la web) no puede leerse acá
  // como "No tiene". appData.cupones viene en loadCore, así que no depende de
  // loadingHistorial.
  const descuento = useMemo(
    () =>
      cuponDescuentoDePatente(appData.cupones, c.patente, "local") ??
      cuponDescuentoDePatente(appData.cupones, c.patente, "web"),
    [appData.cupones, c.patente]
  );

  // Categoría del programa de rewards (ver @/lib/helpers/niveles): por correo,
  // suma todas las patentes de la cuenta, igual que la app y el mesón.
  const fichasCuenta = useMemo(() => fichasDeLaCuenta(cliente, appData.clientes), [cliente, appData.clientes]);
  const nivel = useMemo(() => {
    const ids = new Set(fichasCuenta.map((f) => f.id));
    return estadoNivel(appData.ingresos.filter((i) => ids.has(i.clienteId)));
  }, [appData.ingresos, fichasCuenta]);
  const patentesCuenta = fichasCuenta.filter((f) => f.patente).length;

  // Programa de referidos: su código es la patente (zplash.cl/?ref=PATENTE).
  const referidos = useMemo(() => referidosDePatente(appData.cupones, c.patente), [appData.cupones, c.patente]);

  // Los códigos que este cliente tiene vivos ahora mismo. Sale de
  // appData.cupones, que `commit` actualiza en el acto: el código aparece acá
  // apenas se genera con el atajo de más abajo, sin cerrar la ficha ni ir a
  // B2B/Tickets a buscarlo.
  const cuponesVigentes = useMemo(
    () => cuponesVigentesDeCliente(appData.cupones, { patente: c.patente, email: cliente.email, rut: c.rut }),
    [appData.cupones, c.patente, cliente.email, c.rut]
  );
  const [enviandoCodigo, setEnviandoCodigo] = useState("");
  const [envios, setEnvios] = useState<Record<string, string>>({});

  async function enviarCodigo(codigo: string, canales: CanalEnvioCupon[]) {
    setEnviandoCodigo(codigo);
    try {
      const r = await enviarCuponAlCliente(c.id, codigo, canales);
      setEnvios((prev) => ({ ...prev, [codigo]: r.join(" · ") }));
    } catch {
      setEnvios((prev) => ({ ...prev, [codigo]: "No se pudo enviar (sin conexión)" }));
    } finally {
      setEnviandoCodigo("");
    }
  }

  // Quitarle un descuento o ticket de lavado mal emitido sin ir a B2B/Tickets:
  // mismo commit que usa esa tabla (useCuponesList.eliminar), que se lleva la
  // fila de la base. Confirmación en dos pasos acá mismo (como "Cobrar
  // ahora"): el ConfirmModal global reemplazaría esta ficha.
  const [confirmarBorrar, setConfirmarBorrar] = useState("");
  // El servidor solo deja borrar cupones a MODULOS_BORRAN_CUPONES (un perfil
  // solo "operador" no puede): sin esto el botón terminaría en "sin conexión".
  const { ui } = useAppUi();
  const puedeBorrarCupones = tieneAlgunoDe(ui.perfilActual?.modulos, MODULOS_BORRAN_CUPONES);

  function eliminarCupon(cup: Cupon) {
    setConfirmarBorrar("");
    commit({ cupones: appData.cupones.filter((x) => x.id !== cup.id) });
  }

  // Atajo para entregarle un cupón desde acá mismo: se montan los MISMOS
  // formularios de B2B/Tickets (no una copia recortada), así cualquier
  // parámetro que se agregue allá aparece también acá. Lo único que cambia
  // es que llegan prellenados con este cliente — ver el efecto de abajo.
  const [entregar, setEntregar] = useState<"descuento" | "vale" | null>(null);
  const nombreRef = useRef<HTMLInputElement>(null);
  const cantidadRef = useRef<HTMLInputElement>(null);
  const caducidadRef = useRef<HTMLInputElement>(null);
  const razonSocialRef = useRef<HTMLInputElement>(null);
  const rutRef = useRef<HTMLInputElement>(null);
  const direccionRef = useRef<HTMLInputElement>(null);
  const giroRef = useRef<HTMLInputElement>(null);
  const dNombreRef = useRef<HTMLInputElement>(null);
  const dCaducidadRef = useRef<HTMLInputElement>(null);
  const dPatenteRef = useRef<HTMLInputElement>(null);
  const generarCupones = useGenerarCupones(
    { nombreRef, cantidadRef, caducidadRef, razonSocialRef, rutRef, direccionRef, giroRef },
    { patente: c.patente, email: cliente.email }
  );
  // Emitido desde la ficha, el ticket le llega solo al cliente (WhatsApp y
  // correo) con beneficio, caducidad y condiciones, para que lo pueda usar o
  // reenviar sin que nadie se acuerde de apretar "Enviar". De a uno: son
  // mensajes al mismo número y el resultado de cada uno se pinta en su fila.
  async function generarYEnviar() {
    const nuevos = await generarCupones.generar();
    for (const cup of nuevos ?? []) await enviarCodigo(cup.codigo, ["whatsapp", "correo"]);
    return nuevos;
  }
  const crearDescuento = useCrearDescuento({ dNombreRef, dCaducidadRef, dPatenteRef }, { email: cliente.email });
  const { setPatentesAbierto, setPatentesTexto } = generarCupones;
  const nCupones = appData.cupones.length;

  // Prellenado del atajo. Corre al abrir cada formulario y después de cada
  // emisión (dep `nCupones`): los hooks de B2B limpian sus campos al terminar
  // y devuelven `patentesAbierto` a true, así que sin esto un segundo ticket
  // emitido sin cerrar el modal saldría abierto a CUALQUIER patente. La
  // patente se reimpone siempre (es de quién es este atajo); nombre y
  // cantidad solo si están vacíos, para no pisar lo que se esté tipeando.
  // Los campos son inputs no controlados de B2B, por eso se escriben por ref.
  useEffect(() => {
    if (entregar === "descuento") {
      if (dNombreRef.current && !dNombreRef.current.value) dNombreRef.current.value = `Cortesía ${c.nombre}`;
      if (dPatenteRef.current) dPatenteRef.current.value = c.patente;
      return;
    }
    if (entregar === "vale") {
      if (nombreRef.current && !nombreRef.current.value) nombreRef.current.value = `Cortesía ${c.nombre}`;
      if (cantidadRef.current && !cantidadRef.current.value) cantidadRef.current.value = "1";
      // Lote acotado a este auto: el ticket es para él, no abierto a cualquiera.
      setPatentesAbierto(false);
      setPatentesTexto(c.patente);
    }
  }, [entregar, nCupones, c.nombre, c.patente, setPatentesAbierto, setPatentesTexto]);
  const [suscripcion, setSuscripcion] = useState<SuscripcionOneclickInfo | null>(null);
  const [cobrando, setCobrando] = useState(false);
  const [confirmarCobro, setConfirmarCobro] = useState(false);
  const [confirmarAnular, setConfirmarAnular] = useState(false);
  const [errSuscripcion, setErrSuscripcion] = useState("");
  const [okSuscripcion, setOkSuscripcion] = useState("");

  // Historial de compras completo del cliente — al estilo del pedido de
  // cliente en WooCommerce: qué compró, cuándo, cuánto pagó y con qué
  // comprobante, sin importar si fue por web, automático o registrado a
  // mano en local. appData.ventas llega en la oleada "historial" (ver
  // loadingHistorial), igual que visitasPeriodo/visitasPlan más abajo.
  const ventasCliente = useMemo(
    () => appData.ventas.filter((v) => v.clienteId === c.id).sort((a, b) => (a.fecha < b.fecha ? 1 : -1)),
    [appData.ventas, c.id]
  );
  const [detallePagos, setDetallePagos] = useState<Record<string, DetallePagoVenta>>({});
  // Para mostrar precio − descuento = pagó en cada compra (ver desgloseVenta).
  const cuponesPorCodigo = useMemo(() => indexarCuponesPorCodigo(appData.cupones), [appData.cupones]);

  // Devolución a la tarjeta de un pago Transbank. El contra-asiento lo
  // inserta la Server Action directo en la base (igual que "Cobrar ahora"
  // registra su venta server-side); appData.ventas recién lo trae en la
  // próxima carga, así que lo recién reembolsado se guarda acá para pintarlo
  // al tiro y dejar el botón en "Reembolsada".
  const [reembolsosHechos, setReembolsosHechos] = useState<Venta[]>([]);
  const [reembolsoAbierto, setReembolsoAbierto] = useState("");
  const [motivoReembolso, setMotivoReembolso] = useState("");
  // Monto a devolver, editable para permitir devolución parcial. Se abre
  // prellenado con el total de la venta; el tope real lo valida el servidor
  // contra lo cobrado por Transbank.
  const [montoReembolso, setMontoReembolso] = useState("");
  // Solo para ventas de plan: el administrador elige si además se le quita al
  // cliente el mes que dio esa compra (ver reembolsarVentaTarjeta).
  const [anularVigencia, setAnularVigencia] = useState(false);
  const [reembolsando, setReembolsando] = useState(false);
  const [errReembolso, setErrReembolso] = useState("");
  // Comprobante de una devolución ya hecha: el mismo HTML del correo que le
  // llegó al cliente (ver obtenerComprobanteReembolso), en un iframe para
  // verlo e imprimirlo/guardarlo como PDF.
  const [comprobanteReembolso, setComprobanteReembolso] = useState<{ ventaId: string; html: string } | null>(null);
  const iframeComprobante = useRef<HTMLIFrameElement>(null);
  // Reenvío del comprobante abierto por correo: por defecto al de la ficha,
  // editable por si el cliente pide otra dirección.
  const [correoComprobante, setCorreoComprobante] = useState("");
  const [enviandoComprobante, setEnviandoComprobante] = useState(false);
  const [avisoComprobante, setAvisoComprobante] = useState<{ ok: boolean; texto: string } | null>(null);

  async function reenviarComprobante() {
    if (!comprobanteReembolso) return;
    setEnviandoComprobante(true);
    setAvisoComprobante(null);
    try {
      const r = await reenviarComprobanteReembolsoPorCorreo(comprobanteReembolso.ventaId, correoComprobante);
      setAvisoComprobante(r.ok ? { ok: true, texto: `Enviado a ${correoComprobante.trim()}.` } : { ok: false, texto: r.error });
    } catch {
      setAvisoComprobante({ ok: false, texto: "No se pudo enviar (sin conexión)." });
    } finally {
      setEnviandoComprobante(false);
    }
  }

  // El último clic manda: si llegan respuestas desordenadas, las viejas se
  // descartan para que el visor (y el reenvío) no queden en otra devolución.
  const ultimoComprobantePedido = useRef("");
  async function verComprobanteReembolso(v: Venta) {
    ultimoComprobantePedido.current = v.id;
    setComprobanteReembolso(null);
    setErrReembolso("");
    setAvisoComprobante(null);
    setCorreoComprobante(cliente.email || "");
    try {
      const r = await obtenerComprobanteReembolso(v.id);
      if (ultimoComprobantePedido.current !== v.id) return;
      if ("html" in r) setComprobanteReembolso({ ventaId: v.id, html: r.html });
      else setErrReembolso(r.error);
    } catch {
      if (ultimoComprobantePedido.current === v.id) setErrReembolso("No se pudo cargar el comprobante (sin conexión).");
    }
  }

  const filasHistorial = useMemo(() => [...reembolsosHechos, ...ventasCliente], [reembolsosHechos, ventasCliente]);
  // Tickets que vencieron sin usarse, intercalados por fecha con las compras
  // (los reembolsos recién hechos quedan arriba, como antes). No son ventas:
  // solo informan, sin monto ni acciones.
  const ticketsVencidos = useMemo(
    () => ticketsVencidosDeCliente(appData.cupones, { patente: c.patente, email: cliente.email, rut: c.rut }),
    [appData.cupones, c.patente, cliente.email, c.rut]
  );
  // Próximo cobro de la tarjeta inscrita, como primera fila del historial.
  // Solo si está activa: el cron no cobra las suspendidas ni las canceladas.
  const proximoCobroActivo = suscripcion?.estado === "activa" ? suscripcion.proximoCobro : null;
  const filasConVencidos = useMemo(() => {
    const resto: (Venta | (typeof ticketsVencidos)[number])[] = [...ventasCliente, ...ticketsVencidos];
    resto.sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
    return [...reembolsosHechos, ...resto];
  }, [reembolsosHechos, ventasCliente, ticketsVencidos]);
  // Ids de ventas que ya tienen su contra-asiento (id "reembolso-<ventaId>",
  // ver idVentaReembolso en @/lib/pagos/reembolsarVenta).
  const ventasReembolsadas = useMemo(
    () => new Set(filasHistorial.filter((v) => v.tipo === TIPO_VENTA_REEMBOLSO).map((v) => v.id.replace(/^reembolso-/, ""))),
    [filasHistorial]
  );

  async function ejecutarReembolso(v: Venta) {
    setReembolsando(true);
    setErrReembolso("");
    try {
      const r = await reembolsarVenta(v.id, motivoReembolso, Number(montoReembolso), anularVigencia && TIPOS_VENTA_PLAN.has(v.tipo));
      if (!r.ok) {
        setErrReembolso(r.error);
        return;
      }
      // El server ya escribió el vencimiento: solo se refleja local, sin commit.
      const vencimiento = r.vencimiento;
      if (vencimiento) {
        aplicarLocal((d) => ({ clientes: d.clientes.map((x) => (x.id === c.id ? { ...x, vencimiento } : x)) }));
      }
      setReembolsosHechos((prev) => [r.venta, ...prev]);
      setReembolsoAbierto("");
      setMotivoReembolso("");
    } catch {
      setErrReembolso("No se pudo hacer el reembolso (sin conexión).");
    } finally {
      setReembolsando(false);
    }
  }

  const cerrar = () => patchUi({ modal: null });

  useEffect(() => {
    // Comprador de la tienda sin auto: no hay cobro automático que buscar.
    // (El modal lleva key por ficha en ModalRoot: `suscripcion` parte en null.)
    if (!c.patente) return;
    let obsoleto = false;
    obtenerSuscripcionOneclick(c.patente)
      .then((s) => {
        if (!obsoleto) setSuscripcion(s);
      })
      .catch(() => {
        if (!obsoleto) setSuscripcion(null);
      });
    return () => {
      obsoleto = true;
    };
  }, [c.patente]);

  // Lo que este cliente dejó en el libro de reclamos/sugerencias (matchea por
  // email, ver @/db/schema/libro). Sin email no hay sesión de portal posible,
  // así que tampoco hay nada que pedir. El estado guarda DE QUIÉN es la
  // respuesta y el render solo la usa si sigue siendo el email de la ficha:
  // el modal se reusa entre fichas (no lleva key en ModalRoot) y sin esto los
  // reclamos de un cliente podían quedar pintados en la ficha del siguiente.
  const [libroCargado, setLibroCargado] = useState<{ email: string; rows: LibroComentario[] } | null>(null);
  useEffect(() => {
    const email = cliente.email;
    if (!email) return;
    let obsoleto = false;
    obtenerLibroComentarios(email)
      .then((rows) => {
        if (!obsoleto) setLibroCargado({ email, rows });
      })
      .catch(() => {});
    return () => {
      obsoleto = true;
    };
  }, [cliente.email]);
  const comentariosLibro = libroCargado && libroCargado.email === cliente.email ? libroCargado.rows : [];

  // Comprobante real de Transbank (authorizationCode) para las ventas de
  // este cliente que tengan Webpay/Oneclick detrás — ver dataAccess/pagos.ts.
  // Clave de dependencia por ids unidos (no el array en sí, que cambia de
  // referencia en cada render) para no repetir el fetch de más.
  const idsVentas = ventasCliente.map((v) => v.id).join(",");
  useEffect(() => {
    // Sin ventas no hay nada que pedir — detallePagos ya arranca en {} (ver
    // useState arriba), así que no hace falta setState acá para ese caso.
    if (!idsVentas) return;
    obtenerDetallePagosVentas(idsVentas.split(","))
      .then(setDetallePagos)
      .catch(() => setDetallePagos({}));
  }, [idsVentas]);

  // Cobra el ciclo a la tarjeta inscrita, ahora mismo. No es solo un reintento
  // tras un rechazo: también sirve cuando el cobro automático nunca llegó a
  // ejecutarse y el cliente quedó vencido con la tarjeta activa. La protección
  // contra cobrar dos veces el mismo mes vive en cobrarSuscripcion() (revisa
  // que no haya ya una fila "aprobada" para el ciclo), no acá.
  async function cobrarAhora() {
    if (!suscripcion) return;
    setCobrando(true);
    setErrSuscripcion("");
    setOkSuscripcion("");
    try {
      const resultado = await cobrarSuscripcionManual(suscripcion.id);
      if (!resultado) {
        setErrSuscripcion("No se pudo ejecutar el cobro.");
        return;
      }
      const actualizada = await obtenerSuscripcionOneclick(c.patente);
      setSuscripcion(actualizada);
      if (resultado.estado === "rechazada") setErrSuscripcion("La tarjeta rechazó el cobro.");
    } catch {
      setErrSuscripcion("Este ciclo ya fue cobrado o hubo un error.");
    } finally {
      setCobrando(false);
    }
  }

  async function reactivar() {
    if (!suscripcion) return;
    setCobrando(true);
    setErrSuscripcion("");
    setOkSuscripcion("");
    try {
      await reactivarSuscripcionOneclick(suscripcion.id);
      const actualizada = await obtenerSuscripcionOneclick(c.patente);
      setSuscripcion(actualizada);
    } catch {
      setErrSuscripcion("No se pudo reactivar la suscripción.");
    } finally {
      setCobrando(false);
    }
  }

  function suspender() {
    if (!suscripcion) return;
    patchUi({
      modal: {
        type: "confirm",
        mensaje: `¿Suspender la renovación automática de ${c.nombre}? Se pausan los cobros, pero la tarjeta queda inscrita y se puede reactivar después.`,
        confirmLabel: "Suspender",
        danger: false,
        onConfirm: () => {
          setOkSuscripcion("");
          return suspenderSuscripcionOneclick(suscripcion.id);
        },
      },
    });
  }

  // Corta el cobro automático por los dos frentes (Oneclick + la suscripción
  // vieja de WooCommerce) y manda el correo de respaldo — todo eso vive en
  // anularSuscripcion, ver ahí por qué la tarjeta NO se da de baja en
  // Transbank.
  //
  // Confirmación en dos pasos acá mismo y no con el ConfirmModal global (que
  // reemplaza esta ficha y descarta el resultado): cuando WooCommerce rechaza
  // el corte, el cliente QUEDA cobrado y eso hay que mostrarlo. Antes el botón
  // se veía siempre exitoso — se apretaba, la ficha se cerraba, y WooCommerce
  // seguía cobrando en silencio.
  async function anular() {
    setCobrando(true);
    setErrSuscripcion("");
    setOkSuscripcion("");
    try {
      const resultado = await anularSuscripcion(c.id);
      if (!resultado) {
        setErrSuscripcion("No se pudo cancelar la suscripción.");
        return;
      }
      if (resultado.woo === "error") {
        setErrSuscripcion(
          "Se cortó el cobro nuestro, pero WooCommerce rechazó la baja: al cliente le van a seguir cobrando por el sistema anterior. No se le mandó el correo de respaldo — hay que cancelarla a mano en WordPress antes de avisarle."
        );
      } else {
        // Se dice lo que efectivamente se cortó y no un "listo" a secas: con la
        // tarjeta ya suspendida y la suscripción vieja ya cancelada, el botón
        // no hace nada y el operador tiene que poder verlo.
        const cortes = [resultado.oneclick && "el cobro con la tarjeta", resultado.woo === "cancelada" && "la suscripción de WooCommerce"].filter(Boolean);
        setOkSuscripcion(
          (cortes.length ? `Cortado: ${cortes.join(" y ")}.` : "No había ningún cobro automático activo que cortar.") +
            " Se le mandó el correo de respaldo."
        );
      }
      setSuscripcion(await obtenerSuscripcionOneclick(c.patente));
    } catch {
      setErrSuscripcion("No se pudo cancelar la suscripción.");
    } finally {
      setCobrando(false);
      setConfirmarAnular(false);
    }
  }

  // Fichas de la misma persona (mismo teléfono o correo): un segundo auto o la
  // patente vieja de un cambio de auto. Se puede abrir cada una, o fusionarla
  // para dejar todo su recorrido en esta ficha. El RUT no cuenta: suele ser el
  // de la empresa que factura, y juntaría los autos de toda una flota. El
  // teléfono se compara normalizado (+569…), venga como venga escrito.
  const otrasPatentes = useMemo(() => {
    const tel = cliente.telefono && isValidTelefono(cliente.telefono) ? formatTelefono(cliente.telefono) : "";
    const mail = cliente.email?.trim().toLowerCase() || "";
    return appData.clientes.filter(
      (o) =>
        o.id !== c.id &&
        ((!!tel && !!o.telefono && formatTelefono(o.telefono) === tel) || (!!mail && o.email?.trim().toLowerCase() === mail))
    );
  }, [appData.clientes, c.id, cliente.telefono, cliente.email]);
  const [fusionando, setFusionando] = useState(false);
  const [errFusion, setErrFusion] = useState("");
  async function fusionar(o: Cliente) {
    if (
      !window.confirm(
        `Se pasará todo el historial de ${o.patente} (ventas, ingresos, citas, mensajes, cobro automático) a ${c.patente} y se eliminará la ficha ${o.patente}. ¿Continuar?`
      )
    )
      return;
    setFusionando(true);
    setErrFusion("");
    const r = await fusionarClientes(o.id, c.id);
    if (!r.ok) {
      setErrFusion(r.error);
      setFusionando(false);
      return;
    }
    // Cambian ventas, ingresos, citas y la ficha a la vez: más simple recargar
    // que parchar cada colección en memoria.
    window.location.reload();
  }


  const vigente = sigueVigenteHoy(cliente.vencimiento);
  const estadoPlan: { texto: string; variante: VarianteTile } = !tienePlan
    ? { texto: "Sin plan", variante: "neutral" }
    : vigente
      ? { texto: "Vigente", variante: "emerald" }
      : { texto: "Vencido", variante: "rose" };
  const textoRenovacion = !suscripcion
    ? c.renovacionAutoWooDesde
      ? "WooCommerce (sistema anterior)"
      : "No tiene"
    : suscripcion.estado === "activa"
      ? "Activa"
      : suscripcion.estado === "suspendida"
        ? // Mismo texto venga de "Suspender" o de "Cancelar suscripción": las dos
          // dejan la fila igual (el cron solo cobra "activa") y la tarjeta inscrita,
          // así que decir "Suspendida" después de cancelar se leería como que la
          // cancelación no se aplicó.
          "Sin cobro automático (tarjeta guardada)"
        : suscripcion.estado === "cancelada"
          ? "Cancelada"
          : "Pendiente";
  const varianteRenovacion: VarianteTile =
    suscripcion?.estado === "activa" ? "indigo" : suscripcion?.estado === "suspendida" || c.renovacionAutoWooDesde ? "amber" : "neutral";
  const tieneRenovacion = !!(suscripcion || c.renovacionAutoWooDesde);
  const inicial = (cliente.nombre || "?").trim().charAt(0).toUpperCase() || "?";
  const claseInput =
    "h-8 rounded-lg border border-neutral-800 bg-neutral-900/90 px-2 text-sm text-neutral-200 placeholder:text-neutral-500 focus:border-neutral-600 focus:ring-1 focus:ring-neutral-600 focus:outline-none";

  // Pestañas: se montan la primera vez que se abren y después quedan montadas
  // (ocultas) para no perder lo que se esté escribiendo ni volver a pedir
  // datos al servidor cada vez que se cambia de pestaña.
  const [pestana, setPestana] = useState<Pestana>("ficha");
  const [visitadas, setVisitadas] = useState<Pestana[]>(["ficha"]);
  function abrirPestana(p: Pestana) {
    setPestana(p);
    setVisitadas((v) => (v.includes(p) ? v : [...v, p]));
  }

  return (
    <Dialog open onOpenChange={(open) => !open && cerrar()}>
      <DialogContent className="h-[calc(100dvh-2rem)] grid-rows-[auto_auto_minmax(0,1fr)_auto] gap-0 overflow-hidden rounded-2xl border border-neutral-800 bg-[#0c0e12] p-0 text-neutral-100 ring-white/5 [color-scheme:dark] sm:max-w-[min(96vw,1400px)]">
        {/* Encabezado: quién es, su patente y el estado del plan de un vistazo. */}
        <DialogHeader className="flex-row flex-wrap items-center gap-3 border-b border-neutral-800/80 bg-[#0a0c0f] px-5 py-4 pr-12 text-left">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-neutral-700/60 bg-neutral-800/90 text-lg font-semibold text-white">
            {inicial}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <DialogTitle className="break-words text-xl font-semibold tracking-tight text-white">{cliente.nombre}</DialogTitle>
              {/* Mismo cálculo que el dato "Categoría" de más abajo; mientras
                  carga el historial no se muestra para no enseñar una mala. */}
              {!loadingHistorial && <NivelBadge id={nivel.nivel.id} nombre={nivel.nivel.nombre} chico />}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-400">
              {c.patente ? (
                <span className="rounded-md border border-neutral-700 bg-neutral-900 px-2 py-0.5 font-mono font-semibold tracking-widest text-neutral-100">
                  {c.patente}
                </span>
              ) : (
                <span>Sin auto (comprador de la tienda)</span>
              )}
              {/* Mismo formato +569XXXXXXXX con el que sale el WhatsApp (ver
                  formatTelefono): lo que se lee acá es lo que se le manda. */}
              <span className="inline-flex items-center gap-1">
                <Phone className="size-3" />
                {formatTelefono(cliente.telefono) || "Teléfono no disponible"}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Insignia variante={estadoPlan.variante}>{estadoPlan.texto}</Insignia>
            {cliente.nonGrato && <Insignia variante="rose">Non grato</Insignia>}
          </div>
        </DialogHeader>

        <div
          role="tablist"
          aria-label="Secciones de la ficha"
          className="grid grid-cols-3 gap-1 border-b border-neutral-800/80 bg-[#0c0e12] px-2 py-2 sm:flex sm:px-5"
        >
          {PESTANAS.map(({ id, label, icono: Icono }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={pestana === id}
              onClick={() => abrirPestana(id)}
              className={cn(
                "inline-flex min-h-9 min-w-0 items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-center text-xs leading-tight font-medium sm:shrink-0 sm:gap-2 sm:px-3 sm:text-sm sm:whitespace-nowrap transition-colors outline-none focus-visible:ring-1 focus-visible:ring-emerald-500/30",
                pestana === id
                  ? "border-emerald-500/30 bg-neutral-800/90 text-emerald-400"
                  : "border-transparent text-neutral-400 hover:bg-neutral-800/60 hover:text-neutral-100",
              )}
            >
              <Icono className="size-4" />
              {label}
              {/* El libro vive en esta pestaña: sin el contador, un reclamo
                  quedaba oculto para quien no salía de la primera. */}
              {id === "contacto" && comentariosLibro.length > 0 && (
                <span
                  title={`${comentariosLibro.length} en el libro de reclamos y sugerencias`}
                  className="inline-flex min-w-5 items-center justify-center gap-1 rounded-full bg-rose-500/20 px-1.5 text-[11px] font-semibold text-rose-300"
                >
                  <BookOpen className="size-3" aria-hidden />
                  {comentariosLibro.length}
                  <span className="sr-only">en el libro de reclamos</span>
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Solo esta parte se desplaza: encabezado, pestañas y "Cerrar"
            quedan siempre a la vista (sticky no sirve acá: DialogContent es
            un grid y la barra solo podía pegarse dentro de su propia fila). */}
        <div className="min-h-0 min-w-0 overflow-y-auto p-4 sm:p-5">
          {/* ── Ficha del cliente: todos sus datos ── */}
          <div role="tabpanel" hidden={pestana !== "ficha"} className="space-y-4">
            <Panel titulo="Datos del cliente" icono={UserRound}>
              <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
                <Dato label="Nombre">{cliente.nombre}</Dato>
                <Dato label="Patente">
                  {c.patente ? <span className="font-mono tracking-widest">{c.patente}</span> : "Sin auto (comprador de la tienda)"}
                </Dato>
                {/* Mismo formato +569XXXXXXXX con el que sale el WhatsApp (ver
                    formatTelefono): lo que se lee acá es lo que se le manda. */}
                <Dato label="Teléfono">{formatTelefono(cliente.telefono) || "No disponible"}</Dato>
                <Dato label="Correo">
                  <span className="break-all">{cliente.email || "No disponible"}</span>
                </Dato>
                <Dato label="Creado por">{c.creadoPor || "No disponible"}</Dato>
                <Dato label="Fecha de creación">{c.creadoEn ? fmtDate(c.creadoEn) : "-"}</Dato>
                {/* Distinta de la fecha del último pago: es el ancla del ciclo
                    mensual (ver vencimientoAnclado/periodoPlan), así que un pago
                    atrasado no la mueve. Null en la carga histórica de
                    WooCommerce, de ahí el guion. */}
                <Dato label="Contrató el plan">{c.fechaContratacion ? fmtDate(c.fechaContratacion) : "-"}</Dato>
                <Dato label="Válido hasta (incluido)">{cliente.vencimiento ? fmtVencimiento(cliente.vencimiento) : "Sin plan"}</Dato>
                {/* Las pasadas salen de appData.ingresos, que llega en la oleada
                    "historial": antes de eso la categoría saldría mal. */}
                <Dato label="Categoría">
                  {loadingHistorial ? (
                    "…"
                  ) : (
                    <>
                      <NivelBadge id={nivel.nivel.id} nombre={nivel.nivel.nombre} chico />
                      <div className="mt-1 text-[11px] font-normal text-neutral-500">
                        {nivel.pasadas === 1 ? "1 lavado" : `${nivel.pasadas} lavados`} en {DIAS_VENTANA_NIVEL} días
                        {patentesCuenta > 1 ? ` entre sus ${patentesCuenta} patentes` : ""}
                        {nivel.siguiente
                          ? ` · ${nivel.faltaParaSubir === 1 ? "falta" : "faltan"} ${nivel.faltaParaSubir} para ${nivel.siguiente.nombre}`
                          : ""}
                      </div>
                    </>
                  )}
                </Dato>
              </div>
              <div className="mt-4 space-y-3 border-t border-neutral-800/60 pt-4">
                {/* Ver nonGrato en @/db/schema/clientes: marcado, el mesón no lo deja
                    pasar ni le cobra, y por la web tampoco puede pagar. */}
                <label
                  className={cn(
                    "flex items-start gap-2 rounded-lg border p-3 text-sm",
                    cliente.nonGrato ? "border-rose-500/30 bg-rose-950/30" : "border-neutral-800 bg-neutral-900/60",
                  )}
                >
                  <Checkbox
                    className="mt-0.5"
                    checked={!!cliente.nonGrato}
                    onCheckedChange={(marcado) =>
                      commit({
                        clientes: appData.clientes.map((x) => (x.id === c.id ? { ...x, nonGrato: marcado === true } : x)),
                      })
                    }
                  />
                  <span>
                    <span className={cn("font-medium", cliente.nonGrato ? "text-rose-300" : "text-white")}>Cliente non grato</span>
                    <span className="block text-xs text-neutral-400">
                      Marcado, este cliente no puede pasar: el mesón no le da ingreso ni le cobra lavados, y por la web no puede pagar ni se
                      le cobra la renovación automática.
                    </span>
                  </span>
                </label>
              </div>
            </Panel>

            {/* Fichas de la misma persona (mismo teléfono, correo o RUT): se
                pueden abrir para ver su historial o fusionar con esta. */}
            {otrasPatentes.length > 0 && (
              <Panel titulo={`Otras patentes del cliente (${otrasPatentes.length})`} icono={Car}>
                <ul className="divide-y divide-neutral-800/60">
                  {otrasPatentes.map((o) => {
                    const estado = !o.vencimiento
                      ? { texto: "Sin plan", variante: "neutral" as const }
                      : sigueVigenteHoy(o.vencimiento)
                        ? { texto: "Vigente", variante: "emerald" as const }
                        : { texto: "Vencido", variante: "rose" as const };
                    return (
                      <li key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 first:pt-0 last:pb-0">
                        <span className="rounded-md border border-neutral-700 bg-neutral-900 px-2 py-0.5 font-mono text-sm font-semibold tracking-widest text-neutral-100">
                          {o.patente || "Sin auto"}
                        </span>
                        <Insignia variante={estado.variante}>{estado.texto}</Insignia>
                        <span className="min-w-0 flex-1 text-xs text-neutral-400">
                          {o.vencimiento ? `Válido hasta el ${fmtVencimiento(o.vencimiento)} (incluido)` : "Sin plan"}
                          {` · ${o.visitas || 0} visitas`}
                          {o.nombre && o.nombre !== cliente.nombre ? ` · a nombre de ${o.nombre}` : ""}
                        </span>
                        <span className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-8 border-neutral-700 bg-neutral-900 text-neutral-100 hover:bg-neutral-800"
                            onClick={() => patchUi({ modal: { type: "clienteInfo", data: o } })}
                          >
                            Ver ficha
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-8 text-emerald-400 hover:bg-neutral-800 hover:text-emerald-300"
                            disabled={fusionando}
                            onClick={() => fusionar(o)}
                          >
                            Pasar su historial acá y eliminarla
                          </Button>
                        </span>
                      </li>
                    );
                  })}
                </ul>
                {errFusion && <p className="mt-2 text-xs text-rose-400">{errFusion}</p>}
              </Panel>
            )}

            <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">
              <Panel titulo="Visitas y referidos" icono={Activity} className="lg:col-span-7">
                <div className="grid grid-cols-3 gap-3 border-b border-neutral-800/40 pb-3">
                  {/* Mes del PLAN (ciclo anclado a fechaContratacion, ver
                    periodoPlan), no el mes calendario. Sin plan no hay ciclo que
                    contar —periodoPlan cae a una ventana móvil de 30 días, que
                    leída acá como "su mes" engaña—, y para ese caso ya está el
                    campo de los últimos 30 días.
                    visitasPeriodo/visitasPlan salen de appData.ingresos, que
                    llega en la oleada "historial" (ver AppContext) — mientras
                    no esté, mostrarían 0 (parece "nunca viene") en vez de la
                    cifra real. Ver diagnóstico de performance 2026-08-10. */}
                  <Metrica
                    label="Mes de plan"
                    punto="bg-emerald-400"
                    valor={!tienePlan ? "—" : loadingHistorial ? "…" : visitasPeriodo}
                    detalle={
                      !tienePlan
                        ? "No aplica (sin plan)"
                        : `${fmtFecha(inicioPeriodo.toISOString())} - ${fmtFecha(finPeriodo.toISOString())}`
                    }
                  />
                  <Metrica label="Totales" punto="bg-sky-400" valor={c.visitas || 0} />
                  <Metrica
                    label={tienePlan ? "Desde que contrató" : "Últimos 30 días"}
                    punto="bg-amber-400"
                    valor={loadingHistorial ? "…" : visitasPlan}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3 pt-3">
                  <Dato label="Código de referido">
                    <span className="font-mono tracking-widest">{c.patente || "—"}</span>
                    {c.patente && <div className="text-[11px] font-normal text-neutral-500">zplash.cl/?ref={c.patente}</div>}
                  </Dato>
                  <Dato label="Clientes referidos">
                    {referidos.llegaron === 0
                      ? "Ninguno todavía"
                      : `${referidos.llegaron} llegaron · ${referidos.usaron} ya usaron su descuento`}
                  </Dato>
                </div>
              </Panel>

              <Panel titulo="Estado" icono={ShieldCheck} className="lg:col-span-5">
                <div className="space-y-2.5">
                  <Tile
                    titulo="Plan"
                    variante={estadoPlan.variante}
                    valor={estadoPlan.texto}
                    detalle={cliente.vencimiento ? `Válido hasta el ${fmtVencimiento(cliente.vencimiento)} (incluido)` : undefined}
                  />
                  <Tile
                    titulo="Renovación automática"
                    variante={varianteRenovacion}
                    valor={textoRenovacion}
                    detalle={suscripcion?.cardUltimosDigitos ? `Tarjeta ${suscripcion.cardUltimosDigitos}` : undefined}
                  />
                  <Tile
                    titulo="Descuento disponible"
                    variante={descuento ? "amber" : "neutral"}
                    valor={descuento ? `${beneficioCupon(descuento)}${descuento.canal === "web" ? " (solo por la web)" : ""}` : "No tiene"}
                    detalle={
                      descuento
                        ? `Código ${descuento.codigo} · válido hasta el ${fmtCaducidad(descuento.fechaCaducidad)} (incluido)`
                        : undefined
                    }
                  />
                </div>
              </Panel>
            </div>

            <Panel
              titulo="Códigos vigentes"
              icono={Ticket}
              extra={
                <span className="rounded-full bg-neutral-800 px-2 py-0.5 font-mono text-[10px] text-neutral-400">
                  {cuponesVigentes.length} activos
                </span>
              }
            >
              {cuponesVigentes.length === 0 ? (
                <p className="mb-3 text-sm text-neutral-400">No tiene códigos vigentes.</p>
              ) : (
                <div className="mb-4 divide-y divide-neutral-800/50">
                  {cuponesVigentes.map((cup) => (
                    <div key={cup.id} className="flex flex-wrap items-center gap-2 py-2.5 text-sm first:pt-0">
                      <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-sm font-semibold tracking-widest text-emerald-300">
                        {cup.codigo}
                      </span>
                      <span className="font-medium text-white">{beneficioCupon(cup)}</span>
                      <span className="ml-auto flex flex-wrap items-center gap-1.5">
                        {enviandoCodigo === cup.codigo ? (
                          <span className="text-xs text-neutral-400">Enviando…</span>
                        ) : (
                          ENVIOS_CUPON.map(({ canal, label }) => (
                            <Button
                              key={canal}
                              size="sm"
                              variant="secondary"
                              onClick={() => enviarCodigo(cup.codigo, [canal])}
                              disabled={!!enviandoCodigo}
                            >
                              {label}
                            </Button>
                          ))
                        )}
                        {!puedeBorrarCupones ? null : confirmarBorrar === cup.id ? (
                          <>
                            <span className="text-xs text-neutral-400">
                              ¿Eliminar {cup.tipo === "descuento" ? "este descuento" : "este ticket"}? Deja de funcionar en el local y la
                              web.
                            </span>
                            <Button size="sm" variant="destructive" onClick={() => eliminarCupon(cup)}>
                              Sí, eliminar
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setConfirmarBorrar("")}>
                              No
                            </Button>
                          </>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-rose-400 hover:bg-rose-500/10 hover:text-rose-300"
                            onClick={() => setConfirmarBorrar(cup.id)}
                          >
                            Eliminar
                          </Button>
                        )}
                      </span>
                      {envios[cup.codigo] && <span className="w-full text-xs text-emerald-300/80">{envios[cup.codigo]}</span>}
                      <span className="w-full text-xs text-neutral-500">{detalleCupon(cup).join(" · ")}</span>
                    </div>
                  ))}
                </div>
              )}
              {/* Los cupones se atan a la patente: sin auto, el atajo emitiría
                códigos abiertos que cualquiera podría canjear. */}
              <div className={c.patente ? "mb-2 flex flex-wrap items-center gap-2 border-t border-neutral-800/60 pt-3" : "hidden"}>
                <span className="text-[11px] font-medium text-neutral-400">Entregar cupón</span>
                <Button
                  variant={entregar === "descuento" ? "default" : "secondary"}
                  onClick={() => setEntregar(entregar === "descuento" ? null : "descuento")}
                >
                  Descuento
                </Button>
                <Button
                  variant={entregar === "vale" ? "default" : "secondary"}
                  onClick={() => setEntregar(entregar === "vale" ? null : "vale")}
                >
                  Ticket de lavado
                </Button>
                {/* Mi Cuenta lista los códigos por el correo (ver cuponesDeLaCuentaWhere). */}
                {!cliente.email?.trim() && (
                  <span className="text-xs text-neutral-400">Sin correo en la ficha: el cupón no aparecerá en su Mi Cuenta</span>
                )}
              </div>
              {entregar === "descuento" && (
                <CrearDescuentoForm {...crearDescuento} dNombreRef={dNombreRef} dCaducidadRef={dCaducidadRef} dPatenteRef={dPatenteRef} />
              )}
              {entregar === "vale" && (
                <GenerarCuponesForm
                  {...generarCupones}
                  generar={generarYEnviar}
                  nombreRef={nombreRef}
                  cantidadRef={cantidadRef}
                  caducidadRef={caducidadRef}
                  razonSocialRef={razonSocialRef}
                  rutRef={rutRef}
                  direccionRef={direccionRef}
                  giroRef={giroRef}
                />
              )}
            </Panel>
          </div>

          {/* ── Contacto y mensajería ── */}
          {visitadas.includes("contacto") && (
            <div role="tabpanel" hidden={pestana !== "contacto"} className="space-y-4">
              <Panel titulo="Contacto" icono={UserRound}>
                <div className="space-y-4">
                  <CambiosContactoCliente cliente={cliente} />

                  {/* Corta SOLO lo automático: las plantillas que mandan las reglas de
                    WhatsApp y de correo (aviso de vencimiento, ofertas, campañas), ver
                    sinComunicacionAuto en @/db/schema/clientes. Lo manual desde acá
                    —mandarle un código, escribirle por el chat— sigue andando. Para el
                    cliente que pide "no me manden más mensajes" sin apagarle la regla
                    a todos los demás. */}
                  <label className="flex items-start gap-2 rounded-lg border border-neutral-800 bg-neutral-900/60 p-3 text-sm">
                    <Checkbox
                      className="mt-0.5"
                      checked={!cliente.sinComunicacionAuto}
                      onCheckedChange={(marcado) => {
                        // La baja de SMS vale por celular (ver celularDadoDeBaja):
                        // al volver a activarlo se saca de todas sus fichas, o
                        // la de otro auto lo seguiría dejando sin mensajes.
                        const clave = (t?: string) => (t ?? "").replace(/\D/g, "").slice(-9);
                        const suya = clave(cliente.telefono);
                        commit({
                          clientes: appData.clientes.map((x) => {
                            if (x.id === c.id) return { ...x, sinComunicacionAuto: marcado !== true };
                            const otroAuto = marcado === true && x.sinComunicacionAuto && suya.length === 9 && clave(x.telefono) === suya;
                            return otroAuto ? { ...x, sinComunicacionAuto: false } : x;
                          }),
                        });
                      }}
                    />
                    <span>
                      <span className="font-medium text-white">Recibe mensajes automáticos</span>
                      <span className="block text-xs text-neutral-400">
                        Plantillas de WhatsApp y correos que mandan las reglas. Desmarcado, este cliente queda fuera de todas; los envíos
                        manuales desde esta ficha siguen funcionando. Los SMS se cortan para el celular, aunque tenga otros autos; al volver a
                        marcarlo se activa en todos.
                      </span>
                    </span>
                  </label>
                </div>
              </Panel>

              <Panel className={SIN_SEPARADOR}>
                <RecorridoCliente cliente={c} mostrar="comunicaciones" />
              </Panel>

              {comentariosLibro.length > 0 && (
                <Panel titulo="Libro de reclamos y sugerencias" icono={BookOpen}>
                  <div className="space-y-2 text-sm">
                    {comentariosLibro.map((com) => (
                      <div key={com.id} className="rounded-lg border border-neutral-800 bg-neutral-900/60 p-3">
                        <div className="mb-1 flex items-center justify-between gap-3">
                          <span className="font-medium text-white">{TIPO_LIBRO_LABELS[com.tipo]}</span>
                          <span className="font-mono text-xs text-neutral-500">{fmtDate(com.creadoEn)}</span>
                        </div>
                        <p className="whitespace-pre-wrap text-neutral-300">{com.mensaje}</p>
                      </div>
                    ))}
                  </div>
                </Panel>
              )}
            </div>
          )}

          {/* ── Pagos e historial de compras, junto a los ingresos ── */}
          {visitadas.includes("pagos") && (
            <div role="tabpanel" hidden={pestana !== "pagos"} className="space-y-4">
              {/* También se muestra sin fila Oneclick cuando el cliente arrastra una
                suscripción de WooCommerce (ver renovacionAutoWooDesde): ahí el cobro
                automático vive allá y es el que hay que poder cortar desde acá. */}
              {tieneRenovacion && (
                <Panel titulo="Renovación automática" icono={CreditCard} className="lg:col-span-7">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <Dato label="Estado">
                      {textoRenovacion}
                      {suscripcion?.cardUltimosDigitos ? ` (tarjeta ${suscripcion.cardUltimosDigitos})` : ""}
                    </Dato>
                    {suscripcion?.proximoCobro && <Dato label="Próximo cobro">{fmtDate(suscripcion.proximoCobro)}</Dato>}
                    {suscripcion?.ultimoCobro && (
                      <Dato label="Último intento">
                        <span className={suscripcion.ultimoCobro.estado === "aprobada" ? "text-emerald-400" : "text-rose-400"}>
                          {suscripcion.ultimoCobro.estado === "aprobada" ? "Aprobado" : "Rechazado"}
                        </span>{" "}
                        — {fmtDate(suscripcion.ultimoCobro.fecha)}
                      </Dato>
                    )}
                  </div>
                  {(suscripcion?.estado === "activa" || suscripcion?.estado === "suspendida" || c.renovacionAutoWooDesde) && (
                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-neutral-800/60 pt-4">
                      {/* Antes solo aparecía si el último intento había sido
                        rechazado, así que el caso más común de "tiene tarjeta y no
                        se le cobró" (el cobro nunca se ejecutó, no hay intento
                        previo) se quedaba sin botón. Confirmación en dos pasos acá
                        mismo en vez del ConfirmModal global: ese reemplaza esta
                        ficha y se perdería el resultado del cobro. */}
                      {suscripcion?.estado === "activa" &&
                        (confirmarCobro ? (
                          <>
                            <Button
                              onClick={() => {
                                setConfirmarCobro(false);
                                cobrarAhora();
                              }}
                              disabled={cobrando}
                            >
                              {cobrando ? "Cobrando..." : `Sí, cobrar la tarjeta ${suscripcion.cardUltimosDigitos || ""}`.trim()}
                            </Button>
                            <Button variant="ghost" onClick={() => setConfirmarCobro(false)} disabled={cobrando}>
                              No cobrar
                            </Button>
                          </>
                        ) : (
                          <Button variant="secondary" onClick={() => setConfirmarCobro(true)} disabled={cobrando}>
                            {cobrando ? "Cobrando..." : "Cobrar ahora"}
                          </Button>
                        ))}
                      {suscripcion?.estado === "activa" && (
                        <Button variant="secondary" onClick={suspender} disabled={cobrando}>
                          Suspender
                        </Button>
                      )}
                      {suscripcion?.estado === "suspendida" && (
                        <Button variant="secondary" onClick={reactivar} disabled={cobrando}>
                          {cobrando ? "Reactivando..." : "Reactivar"}
                        </Button>
                      )}
                      {(suscripcion?.estado === "activa" || c.renovacionAutoWooDesde) &&
                        (confirmarAnular ? (
                          <>
                            <Button variant="destructive" onClick={anular} disabled={cobrando}>
                              {cobrando ? "Cancelando..." : "Sí, dejar de cobrarle"}
                            </Button>
                            <Button variant="ghost" onClick={() => setConfirmarAnular(false)} disabled={cobrando}>
                              No cancelar
                            </Button>
                            <p className="w-full text-xs text-neutral-400">
                              Deja de cobrarse automáticamente (acá y en WooCommerce si arrastra una del sistema anterior) y se le manda un
                              correo de respaldo. La tarjeta le queda guardada en su cuenta.
                            </p>
                          </>
                        ) : (
                          <Button variant="destructive" onClick={() => setConfirmarAnular(true)} disabled={cobrando}>
                            Cancelar suscripción
                          </Button>
                        ))}
                      {errSuscripcion && <p className="w-full text-sm text-rose-400">{errSuscripcion}</p>}
                      {okSuscripcion && <p className="w-full text-sm text-neutral-400">{okSuscripcion}</p>}
                    </div>
                  )}
                </Panel>
              )}

              <Panel titulo="Historial de compras" icono={Receipt}>
                {loadingHistorial ? (
                  <p className="text-sm text-neutral-400">Cargando…</p>
                ) : ventasCliente.length === 0 && ticketsVencidos.length === 0 && !proximoCobroActivo ? (
                  <p className="text-sm text-neutral-400">Este cliente todavía no tiene compras registradas.</p>
                ) : (
                  // min-w-0: DialogContent es un grid (ver dialog.tsx) y sin esto
                  // sus hijos no se dejan achicar por debajo del ancho natural de
                  // la tabla, empujando TODO el diálogo más ancho. overflow-x-auto
                  // acá adentro contiene el scroll horizontal donde corresponde.
                  // Sin límite de alto a propósito: el popup entero ya tiene su
                  // propio tope/scroll vertical para historiales muy largos.
                  <div className="min-w-0 overflow-x-auto">
                    <Table className="text-xs text-neutral-300">
                      <TableHeader>
                        <TableRow className="border-neutral-800/60 hover:bg-transparent">
                          {["Fecha", "Tipo", "Precio", "Descuento", "Pagó", "Origen", "Método", "Comprobante", ""].map((h, i) => (
                            <TableHead key={i} className="text-[11px] font-normal text-neutral-400">
                              {h}
                            </TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody className="[&_tr]:border-neutral-800/40">
                        {proximoCobroActivo && (
                          <TableRow className="bg-indigo-950/20 text-indigo-200/80 hover:bg-indigo-950/30">
                            <TableCell className="whitespace-nowrap font-mono">{fmtDate(proximoCobroActivo)}</TableCell>
                            <TableCell className="whitespace-nowrap">Próximo cobro automático</TableCell>
                            <TableCell>-</TableCell>
                            <TableCell>-</TableCell>
                            <TableCell>-</TableCell>
                            <TableCell>Oneclick</TableCell>
                            <TableCell className="whitespace-nowrap">
                              {suscripcion?.cardUltimosDigitos ? `Tarjeta ${suscripcion.cardUltimosDigitos}` : "Tarjeta"}
                            </TableCell>
                            <TableCell>-</TableCell>
                            <TableCell />
                          </TableRow>
                        )}
                        {filasConVencidos.map((v) => {
                          if (!("id" in v)) {
                            return (
                              <TableRow key={`vencidos-${v.lote}-${v.fecha}`} className="text-neutral-500 hover:bg-neutral-800/30">
                                <TableCell className="whitespace-nowrap font-mono">{fmtDate(v.fecha)}</TableCell>
                                <TableCell className="whitespace-nowrap" title={v.lote}>
                                  <span className="mr-1.5 inline-block size-1.5 rounded-full bg-amber-400/70 align-middle" />
                                  {v.cantidad === 1 ? "Venció 1 ticket sin usar" : `Vencieron ${v.cantidad} tickets sin usar`}
                                  {v.lote ? ` (${v.lote})` : ""}
                                </TableCell>
                                <TableCell>-</TableCell>
                                <TableCell>-</TableCell>
                                <TableCell>-</TableCell>
                                <TableCell>-</TableCell>
                                <TableCell>-</TableCell>
                                <TableCell>-</TableCell>
                                <TableCell />
                              </TableRow>
                            );
                          }
                          const detalle = detallePagos[v.id];
                          const desglose = desgloseVenta(v, cuponesPorCodigo);
                          // Solo pagos que Transbank cobró de verdad se pueden
                          // devolver desde acá (efectivo/POS GETNET/transferencia
                          // se devuelven por fuera y se registran a mano).
                          const reembolsable =
                            !!detalle && detalle.responseCode === 0 && v.tipo !== TIPO_VENTA_REEMBOLSO && (v.precio || 0) > 0;
                          return (
                            <TableRow key={v.id} className="hover:bg-neutral-800/30">
                              <TableCell className="whitespace-nowrap font-mono text-neutral-400">{fmtDate(v.fecha)}</TableCell>
                              <TableCell
                                className={cn(
                                  "whitespace-nowrap font-medium",
                                  v.tipo === TIPO_VENTA_REEMBOLSO ? "text-rose-300" : "text-white",
                                )}
                                title={v.notas || undefined}
                              >
                                {v.tipo}
                              </TableCell>
                              <TableCell className="whitespace-nowrap font-mono">{fmtCLP(desglose.precioLista)}</TableCell>
                              <TableCell
                                className="whitespace-nowrap font-mono"
                                title={
                                  desglose.cuponCodigo
                                    ? `Código ${desglose.cuponCodigo}${desglose.motivo ? ` · ${desglose.motivo}` : ""}`
                                    : undefined
                                }
                              >
                                {desglose.descuento > 0 ? (
                                  <>
                                    <div className="text-amber-300">{`−${fmtCLP(desglose.descuento)}`}</div>
                                    {desglose.motivo && (
                                      <div className="mt-0.5 whitespace-normal font-sans text-[11px] font-normal leading-snug text-neutral-500">
                                        {desglose.motivo}
                                      </div>
                                    )}
                                  </>
                                ) : desglose.cuponSinMonto ? (
                                  `Cupón ${desglose.cuponCodigo}`
                                ) : (
                                  "-"
                                )}
                              </TableCell>
                              <TableCell className="whitespace-nowrap font-mono font-semibold text-white">
                                {fmtCLP(desglose.total)}
                              </TableCell>
                              <TableCell className="whitespace-nowrap">{v.creadoPor || "-"}</TableCell>
                              <TableCell className="whitespace-nowrap capitalize">{v.metodoPago || "-"}</TableCell>
                              <TableCell>
                                {detalle ? (
                                  <span
                                    title={`${detalle.origen === "webpay" ? "Webpay" : "Oneclick"} · buyOrder ${detalle.buyOrder}`}
                                    className={cn(
                                      "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[11px] font-medium",
                                      detalle.responseCode === 0
                                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                                        : "border-rose-500/30 bg-rose-500/10 text-rose-400",
                                    )}
                                  >
                                    {detalle.responseCode === 0 ? <CheckCircle2 className="size-3" /> : <AlertCircle className="size-3" />}
                                    {detalle.authorizationCode || "-"}
                                  </span>
                                ) : (
                                  <span className="font-mono">{v.voucher || "-"}</span>
                                )}
                              </TableCell>
                              <TableCell className="whitespace-nowrap">
                                {v.tipo === TIPO_VENTA_REEMBOLSO && v.creadoPor === CREADO_POR_REEMBOLSO && (
                                  <Button size="sm" variant="ghost" onClick={() => verComprobanteReembolso(v)}>
                                    Comprobante
                                  </Button>
                                )}
                                {reembolsable &&
                                  (ventasReembolsadas.has(v.id) ? (
                                    <span className="text-xs text-neutral-500">Reembolsada</span>
                                  ) : reembolsoAbierto === v.id ? (
                                    (() => {
                                      const montoNum = Number(montoReembolso);
                                      const montoValido = Number.isInteger(montoNum) && montoNum > 0 && montoNum <= (v.precio || 0);
                                      return (
                                        <div className="flex items-center gap-2">
                                          <input
                                            className={cn(claseInput, "w-48")}
                                            placeholder="Motivo del reembolso"
                                            value={motivoReembolso}
                                            onChange={(e) => setMotivoReembolso(e.target.value)}
                                            disabled={reembolsando}
                                            autoFocus
                                          />
                                          <input
                                            type="number"
                                            className={cn(claseInput, "w-28 font-mono")}
                                            title="Monto a devolver (puede ser parcial)"
                                            min={1}
                                            max={v.precio || 0}
                                            value={montoReembolso}
                                            onChange={(e) => setMontoReembolso(e.target.value)}
                                            disabled={reembolsando}
                                          />
                                          {TIPOS_VENTA_PLAN.has(v.tipo) && (
                                            <label
                                              className="flex items-center gap-1.5 text-xs"
                                              title="Le resta al cliente el mes que dio esta compra"
                                            >
                                              <Checkbox
                                                checked={anularVigencia}
                                                onCheckedChange={(m) => setAnularVigencia(m === true)}
                                                disabled={reembolsando}
                                              />
                                              ¿Anular también la vigencia del plan?
                                            </label>
                                          )}
                                          <Button
                                            size="sm"
                                            variant="destructive"
                                            onClick={() => ejecutarReembolso(v)}
                                            disabled={reembolsando || !motivoReembolso.trim() || !montoValido}
                                          >
                                            {reembolsando ? "Reembolsando…" : `Devolver ${montoValido ? fmtCLP(montoNum) : "…"}`}
                                          </Button>
                                          <Button
                                            size="sm"
                                            variant="ghost"
                                            disabled={reembolsando}
                                            onClick={() => {
                                              setReembolsoAbierto("");
                                              setMotivoReembolso("");
                                              setErrReembolso("");
                                            }}
                                          >
                                            No
                                          </Button>
                                        </div>
                                      );
                                    })()
                                  ) : (
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="text-rose-400 hover:bg-rose-500/10 hover:text-rose-300"
                                      onClick={() => {
                                        setReembolsoAbierto(v.id);
                                        setMotivoReembolso("");
                                        setMontoReembolso(String(v.precio || ""));
                                        setAnularVigencia(false);
                                        setErrReembolso("");
                                      }}
                                    >
                                      Reembolsar
                                    </Button>
                                  ))}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                )}
                {errReembolso && <p className="mt-2 text-sm text-rose-400">{errReembolso}</p>}
                {comprobanteReembolso && (
                  <div className="mt-3 overflow-hidden rounded-lg border border-neutral-800">
                    <div className="flex items-center justify-between gap-2 border-b border-neutral-800 bg-neutral-900/80 px-3 py-2">
                      <span className="text-sm font-medium text-white">Comprobante de devolución</span>
                      <div className="flex gap-2">
                        <Button size="sm" variant="outline" onClick={() => iframeComprobante.current?.contentWindow?.print()}>
                          Imprimir / PDF
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setComprobanteReembolso(null)}>
                          Cerrar
                        </Button>
                      </div>
                    </div>
                    {puedeEnviarDocumentosCliente(ui.perfilActual?.modulos) && (
                      <div className="flex flex-wrap items-center gap-2 border-b border-neutral-800 px-3 py-2">
                        <input
                          type="email"
                          className={cn(claseInput, "w-64 max-w-full")}
                          placeholder="correo@cliente.cl"
                          value={correoComprobante}
                          onChange={(e) => setCorreoComprobante(e.target.value)}
                          disabled={enviandoComprobante}
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={reenviarComprobante}
                          disabled={enviandoComprobante || !correoComprobante.trim()}
                        >
                          {enviandoComprobante ? "Enviando…" : "Reenviar por correo"}
                        </Button>
                        {avisoComprobante && (
                          <span className={cn("text-xs", avisoComprobante.ok ? "text-emerald-300/80" : "text-rose-400")}>
                            {avisoComprobante.texto}
                          </span>
                        )}
                      </div>
                    )}
                    <iframe
                      key={comprobanteReembolso.ventaId}
                      ref={iframeComprobante}
                      title="Comprobante de devolución"
                      srcDoc={comprobanteReembolso.html}
                      sandbox="allow-modals allow-same-origin"
                      className="h-[560px] w-full bg-white"
                    />
                  </div>
                )}
              </Panel>

              <Panel className={SIN_SEPARADOR}>
                <RecorridoCliente cliente={c} mostrar="recorrido" />
              </Panel>

              {/* Adjuntos y recorrido traen su propio título y separador: el panel
              solo les pone el marco y les quita la línea de arriba. */}
              <Panel className={SIN_SEPARADOR}>
                <AdjuntosCliente key={c.id} clienteId={c.id} email={cliente.email} />
              </Panel>
            </div>
          )}
        </div>

        <DialogFooter className="m-0 rounded-b-2xl border-t border-neutral-800/80 bg-[#0a0c0f]">
          <Button variant="ghost" onClick={cerrar}>
            Cerrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Pestana = "ficha" | "contacto" | "pagos";

const PESTANAS: { id: Pestana; label: string; icono: LucideIcon }[] = [
  { id: "ficha", label: "Ficha del cliente", icono: IdCard },
  { id: "contacto", label: "Contacto y mensajería", icono: MessageSquare },
  { id: "pagos", label: "Pagos e historial", icono: Receipt },
];

// ── Piezas visuales de la ficha (estilo dashboard: tarjetas oscuras con
// encabezado, números en mono y estados por color) ─────────────────────────

type VarianteTile = "indigo" | "emerald" | "amber" | "rose" | "neutral";

const TILE: Record<VarianteTile, { caja: string; punto: string; valor: string }> = {
  indigo: {
    caja: "border-indigo-500/30 bg-gradient-to-r from-slate-900/90 via-indigo-950/40 to-slate-900/80",
    punto: "bg-indigo-400",
    valor: "text-indigo-200",
  },
  emerald: {
    caja: "border-emerald-500/40 bg-gradient-to-r from-emerald-950/60 via-emerald-900/40 to-emerald-950/30",
    punto: "bg-emerald-400",
    valor: "text-emerald-300",
  },
  amber: {
    caja: "border-amber-500/30 bg-gradient-to-r from-amber-950/50 via-amber-900/30 to-neutral-900/60",
    punto: "bg-amber-400",
    valor: "text-amber-200",
  },
  rose: {
    caja: "border-rose-500/30 bg-gradient-to-r from-rose-950/50 via-neutral-900/60 to-neutral-900/40",
    punto: "bg-rose-400",
    valor: "text-rose-200",
  },
  neutral: {
    caja: "border-neutral-800 bg-neutral-900/60",
    punto: "bg-neutral-500",
    valor: "text-neutral-300",
  },
};

// Los hijos de Adjuntos/Recorrido abren con "border-t pt-…": dentro del panel
// sobra la primera línea.
const SIN_SEPARADOR = "[&>div:first-child]:border-t-0 [&>div:first-child]:pt-0";

function Panel({
  titulo,
  icono: Icono,
  extra,
  className,
  children,
}: {
  titulo?: string;
  icono?: LucideIcon;
  extra?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <article className={cn("min-w-0 rounded-xl border border-neutral-800/90 bg-neutral-900/50 p-4", className)}>
      {titulo && (
        <div className="mb-3 flex items-center justify-between gap-2 border-b border-neutral-800/60 pb-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-white">
            {Icono && <Icono className="size-3.5 text-neutral-400" />}
            {titulo}
          </h2>
          {extra}
        </div>
      )}
      {children}
    </article>
  );
}

function Metrica({ label, valor, detalle, punto }: { label: string; valor: ReactNode; detalle?: string; punto: string }) {
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-start gap-1.5">
        <span className={cn("mt-1 size-1.5 shrink-0 rounded-full", punto)} />
        <span className="text-[11px] leading-tight font-medium text-neutral-400">{label}</span>
      </div>
      <div className="font-mono text-xl font-bold tracking-tight text-white">{valor}</div>
      {detalle && <div className="mt-0.5 text-[11px] text-neutral-500">{detalle}</div>}
    </div>
  );
}

function Dato({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="mb-0.5 text-[11px] font-medium text-neutral-400">{label}</div>
      <div className="text-sm font-medium text-neutral-100">{children}</div>
    </div>
  );
}

function Tile({ titulo, valor, detalle, variante }: { titulo: string; valor: string; detalle?: string; variante: VarianteTile }) {
  const t = TILE[variante];
  return (
    <div className={cn("rounded-lg border p-3", t.caja)}>
      <div className="flex items-center gap-2">
        <span className={cn("size-2 shrink-0 rounded-full", t.punto)} />
        <span className="text-xs font-medium text-white">{titulo}</span>
      </div>
      <div className={cn("mt-1 text-sm font-semibold", t.valor)}>{valor}</div>
      {detalle && <div className="mt-0.5 text-[11px] text-neutral-400">{detalle}</div>}
    </div>
  );
}

function Insignia({ variante, children }: { variante: VarianteTile; children: ReactNode }) {
  const t = TILE[variante];
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium", t.caja, t.valor)}>
      <span className={cn("size-1.5 rounded-full", t.punto)} />
      {children}
    </span>
  );
}
