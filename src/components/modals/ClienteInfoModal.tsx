"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useAppData, useAppUi, useHistorialCliente } from "@/context/AppContext";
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
  tieneAlgunoDe,
  visitasDesdeContratacion,
  visitasPeriodoPlan,
  TIPO_VENTA_REEMBOLSO,
  TIPOS_VENTA_PLAN,
  visitasUltimos30Dias,
} from "@/lib/helpers";
import { desgloseVenta, indexarCuponesPorCodigo } from "@/lib/helpers/desgloseVenta";
import { referidosDePatente } from "@/lib/referidos";
import { TIPO_LIBRO_LABELS, type Cliente, type Cupon, type LibroComentario, type Venta } from "@/types";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { RecorridoCliente } from "@/components/modals/RecorridoCliente";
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
  const { data: appData, commit, aplicarLocal, patchUi, loadingHistorial: cargaInicial } = useAppData();
  // Las pasadas del período, las visitas desde que contrató y el historial de
  // compras de abajo son TODO el historial de este cliente, no la ventana que
  // trae el login (ver loadHistorial): se pide su ficha completa al abrir, con
  // una sola consulta por cliente (ver asegurarHistorialCliente).
  const cargandoCliente = useHistorialCliente(c.id);
  const loadingHistorial = cargaInicial || cargandoCliente;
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

  // Programa de referidos: su código es la patente (zplash.cl/?ref=PATENTE).
  const referidos = useMemo(() => referidosDePatente(appData.cupones, c.patente), [appData.cupones, c.patente]);

  // Los códigos que este cliente tiene vivos ahora mismo. Sale de
  // appData.cupones, que `commit` actualiza en el acto: el código aparece acá
  // apenas se genera con el atajo de más abajo, sin cerrar la ficha ni ir a
  // B2B/Tickets a buscarlo.
  const cuponesVigentes = useMemo(
    () => cuponesVigentesDeCliente(appData.cupones, { patente: c.patente, email: c.email, rut: c.rut }),
    [appData.cupones, c.patente, c.email, c.rut]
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
    { patente: c.patente, email: c.email }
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
  const crearDescuento = useCrearDescuento({ dNombreRef, dCaducidadRef, dPatenteRef });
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
    () => ticketsVencidosDeCliente(appData.cupones, { patente: c.patente, email: c.email, rut: c.rut }),
    [appData.cupones, c.patente, c.email, c.rut]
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

  // `c` es la copia con la que se abrió el modal; lo que se edita desde acá se
  // lee de la fila viva de appData, que `commit` actualiza en el acto (así el
  // check queda marcado apenas se aprieta, sin cerrar y reabrir la ficha).
  const cliente = appData.clientes.find((x) => x.id === c.id) ?? c;

  const cerrar = () => patchUi({ modal: null });

  useEffect(() => {
    // Comprador de la tienda sin auto: no hay cobro automático que buscar.
    if (!c.patente) {
      setSuscripcion(null);
      return;
    }
    obtenerSuscripcionOneclick(c.patente)
      .then(setSuscripcion)
      .catch(() => setSuscripcion(null));
  }, [c.patente]);

  // Lo que este cliente dejó en el libro de reclamos/sugerencias (matchea por
  // email, ver @/db/schema/libro). Sin email no hay sesión de portal posible,
  // así que tampoco hay nada que pedir. El estado guarda DE QUIÉN es la
  // respuesta y el render solo la usa si sigue siendo el email de la ficha:
  // el modal se reusa entre fichas (no lleva key en ModalRoot) y sin esto los
  // reclamos de un cliente podían quedar pintados en la ficha del siguiente.
  const [libroCargado, setLibroCargado] = useState<{ email: string; rows: LibroComentario[] } | null>(null);
  useEffect(() => {
    const email = c.email;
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
  }, [c.email]);
  const comentariosLibro = libroCargado && libroCargado.email === c.email ? libroCargado.rows : [];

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

  // Fichas de la misma persona (mismo teléfono o correo): típicamente la patente
  // vieja de un cambio de auto. Fusionarla deja todo su recorrido en esta ficha.
  const otrasPatentes = appData.clientes.filter(
    (o) =>
      o.id !== c.id &&
      ((!!c.telefono && isValidTelefono(c.telefono) && o.telefono === c.telefono) ||
        (!!c.email && o.email?.toLowerCase() === c.email.toLowerCase()))
  );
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

  return (
    <Dialog open onOpenChange={(open) => !open && cerrar()}>
      <DialogContent className="gap-6 rounded-2xl p-6 sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="text-lg">Información adicional</DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
          <div>
            <div className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Cliente</div>
            <div className="font-medium">{c.nombre}</div>
          </div>
          <div>
            <div className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Patente</div>
            <div className="font-medium">{c.patente || "Sin auto (comprador de la tienda)"}</div>
            {otrasPatentes.map((o) => (
              <div key={o.id} className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                <span>
                  Otra patente del cliente: <strong className="uppercase">{o.patente}</strong>
                </span>
                <Button type="button" variant="link" size="sm" className="h-auto px-0" disabled={fusionando} onClick={() => fusionar(o)}>
                  Pasar su historial acá y eliminarla
                </Button>
              </div>
            ))}
            {errFusion && <p className="text-xs text-destructive">{errFusion}</p>}
          </div>
          <div>
            <div className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Teléfono</div>
            {/* Mismo formato +569XXXXXXXX con el que sale el WhatsApp (ver
                formatTelefono): lo que se lee acá es lo que se le manda. */}
            <div className="font-medium">{formatTelefono(c.telefono) || "No disponible"}</div>
          </div>
          <div>
            <div className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Creado por</div>
            <div className="font-medium">{c.creadoPor || "No disponible"}</div>
          </div>
          <div>
            <div className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Fecha de creación</div>
            <div className="font-medium">{c.creadoEn ? fmtDate(c.creadoEn) : "-"}</div>
          </div>
          <div>
            {/* Distinta de la fecha del último pago: es el ancla del ciclo
                mensual (ver vencimientoAnclado/periodoPlan), así que un pago
                atrasado no la mueve. Null en la carga histórica de
                WooCommerce, de ahí el guion. */}
            <div className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Contrató el plan</div>
            <div className="font-medium">{c.fechaContratacion ? fmtDate(c.fechaContratacion) : "-"}</div>
          </div>
          <div>
            <div className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Válido hasta (incluido)</div>
            <div className="font-medium">{c.vencimiento ? fmtVencimiento(c.vencimiento) : "Sin plan"}</div>
          </div>
          <div>
            <div className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Visitas del mes de plan</div>
            <div className="font-medium">
              {/* Mes del PLAN (ciclo anclado a fechaContratacion, ver
                  periodoPlan), no el mes calendario. Sin plan no hay ciclo que
                  contar —periodoPlan cae a una ventana móvil de 30 días, que
                  leída acá como "su mes" engaña—, y para ese caso ya está el
                  campo de los últimos 30 días de más abajo.
                  visitasPeriodo/visitasPlan salen de appData.ingresos, que
                  llega en la oleada "historial" (ver AppContext) — mientras
                  no esté, mostrarían 0 (parece "nunca viene") en vez de la
                  cifra real. Ver diagnóstico de performance 2026-08-10. */}
              {!tienePlan ? (
                "No aplica (sin plan)"
              ) : loadingHistorial ? (
                "…"
              ) : (
                `${visitasPeriodo} (${fmtFecha(inicioPeriodo.toISOString())} - ${fmtFecha(finPeriodo.toISOString())})`
              )}
            </div>
          </div>
          <div>
            <div className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Visitas totales</div>
            <div className="font-medium">{c.visitas || 0}</div>
          </div>
          <div>
            <div className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">
              {tienePlan ? "Visitas desde que contrató el plan" : "Visitas últimos 30 días"}
            </div>
            <div className="font-medium">{loadingHistorial ? "…" : visitasPlan}</div>
          </div>
          <div>
            <div className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Descuento disponible</div>
            <div className="font-medium">
              {descuento
                ? `${beneficioCupon(descuento)}${descuento.canal === "web" ? " (solo por la web)" : ""} — código ${descuento.codigo}, válido hasta el ${fmtCaducidad(descuento.fechaCaducidad)} (incluido)`
                : "No tiene"}
            </div>
          </div>
          <div>
            <div className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Código de referido</div>
            <div className="font-medium">{c.patente || "—"}</div>
            {c.patente && <div className="text-xs text-muted-foreground">zplash.cl/?ref={c.patente}</div>}
          </div>
          <div>
            <div className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Clientes referidos</div>
            <div className="font-medium">
              {referidos.llegaron === 0
                ? "Ninguno todavía"
                : `${referidos.llegaron} llegaron · ${referidos.usaron} ya usaron su descuento`}
            </div>
          </div>
        </div>

        {/* Corta SOLO lo automático: las plantillas que mandan las reglas de
            WhatsApp y de correo (aviso de vencimiento, ofertas, campañas), ver
            sinComunicacionAuto en @/db/schema/clientes. Lo manual desde acá
            —mandarle un código, escribirle por el chat— sigue andando. Para el
            cliente que pide "no me manden más mensajes" sin apagarle la regla
            a todos los demás. */}
        <label className="flex items-start gap-2 border-t border-border pt-5 text-sm">
          <Checkbox
            className="mt-0.5"
            checked={!cliente.sinComunicacionAuto}
            onCheckedChange={(marcado) =>
              commit({ clientes: appData.clientes.map((x) => (x.id === c.id ? { ...x, sinComunicacionAuto: marcado !== true } : x)) })
            }
          />
          <span>
            <span className="font-medium">Recibe mensajes automáticos</span>
            <span className="block text-xs text-muted-foreground">
              Plantillas de WhatsApp y correos que mandan las reglas. Desmarcado, este cliente queda fuera de todas; los envíos manuales
              desde esta ficha siguen funcionando.
            </span>
          </span>
        </label>

        {/* Ver nonGrato en @/db/schema/clientes: marcado, el mesón no lo deja
            pasar ni le cobra, y por la web tampoco puede pagar. */}
        <label className="-mt-3 flex items-start gap-2 text-sm">
          <Checkbox
            className="mt-0.5"
            checked={!!cliente.nonGrato}
            onCheckedChange={(marcado) =>
              commit({ clientes: appData.clientes.map((x) => (x.id === c.id ? { ...x, nonGrato: marcado === true } : x)) })
            }
          />
          <span>
            <span className={`font-medium ${cliente.nonGrato ? "text-destructive" : ""}`}>Cliente non grato</span>
            <span className="block text-xs text-muted-foreground">
              Marcado, este cliente no puede pasar: el mesón no le da ingreso ni le cobra lavados, y por la web no puede pagar ni se
              le cobra la renovación automática.
            </span>
          </span>
        </label>

        {/* También se muestra sin fila Oneclick cuando el cliente arrastra una
            suscripción de WooCommerce (ver renovacionAutoWooDesde): ahí el cobro
            automático vive allá y es el que hay que poder cortar desde acá. */}
        {(suscripcion || c.renovacionAutoWooDesde) && (
          <div className="grid grid-cols-2 gap-x-5 gap-y-2.5 border-t border-border pt-5 text-sm">
            <div>
              <div className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Renovación automática</div>
              <div className="font-medium">
                {!suscripcion
                  ? "WooCommerce (sistema anterior)"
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
                        : "Pendiente"}
                {suscripcion?.cardUltimosDigitos ? ` (tarjeta ${suscripcion.cardUltimosDigitos})` : ""}
              </div>
            </div>
            {suscripcion?.proximoCobro && (
              <div>
                <div className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Próximo cobro</div>
                <div className="font-medium">{fmtDate(suscripcion.proximoCobro)}</div>
              </div>
            )}
            {suscripcion?.ultimoCobro && (
              <div>
                <div className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Último intento</div>
                <div className="font-medium">
                  {suscripcion.ultimoCobro.estado === "aprobada" ? "Aprobado" : "Rechazado"} — {fmtDate(suscripcion.ultimoCobro.fecha)}
                </div>
              </div>
            )}
            {(suscripcion?.estado === "activa" || suscripcion?.estado === "suspendida" || c.renovacionAutoWooDesde) && (
              <div className="col-span-2 flex flex-wrap items-center gap-2">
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
                      <p className="w-full text-xs text-muted-foreground">
                        Deja de cobrarse automáticamente (acá y en WooCommerce si arrastra una del sistema anterior) y se le manda un
                        correo de respaldo. La tarjeta le queda guardada en su cuenta.
                      </p>
                    </>
                  ) : (
                    <Button variant="destructive" onClick={() => setConfirmarAnular(true)} disabled={cobrando}>
                      Cancelar suscripción
                    </Button>
                  ))}
                {errSuscripcion && <p className="w-full text-sm text-destructive">{errSuscripcion}</p>}
                {okSuscripcion && <p className="w-full text-sm text-muted-foreground">{okSuscripcion}</p>}
              </div>
            )}
          </div>
        )}

        <div className="border-t border-border pt-5">
          <div className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">Códigos vigentes</div>
          {cuponesVigentes.length === 0 ? (
            <p className="mb-3 text-sm text-muted-foreground">No tiene códigos vigentes.</p>
          ) : (
            <div className="mb-3 space-y-1.5">
              {cuponesVigentes.map((cup) => (
                <div key={cup.id} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-mono text-base font-semibold tracking-widest">{cup.codigo}</span>
                  <span className="font-medium">{beneficioCupon(cup)}</span>
                  {enviandoCodigo === cup.codigo ? (
                    <span className="text-xs text-muted-foreground">Enviando…</span>
                  ) : (
                    ENVIOS_CUPON.map(({ canal, label }) => (
                      <Button key={canal} size="sm" variant="secondary" onClick={() => enviarCodigo(cup.codigo, [canal])} disabled={!!enviandoCodigo}>
                        {label}
                      </Button>
                    ))
                  )}
                  {!puedeBorrarCupones ? null : confirmarBorrar === cup.id ? (
                      <>
                        <span className="text-xs text-muted-foreground">
                          ¿Eliminar {cup.tipo === "descuento" ? "este descuento" : "este ticket"}? Deja de funcionar en el local y la web.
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
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => setConfirmarBorrar(cup.id)}
                      >
                        Eliminar
                      </Button>
                    )}
                  {envios[cup.codigo] && <span className="text-xs text-muted-foreground">{envios[cup.codigo]}</span>}
                  <span className="w-full text-xs text-muted-foreground">{detalleCupon(cup).join(" · ")}</span>
                </div>
              ))}
            </div>
          )}
          {/* Los cupones se atan a la patente: sin auto, el atajo emitiría
              códigos abiertos que cualquiera podría canjear. */}
          <div className={c.patente ? "mb-2 flex flex-wrap items-center gap-2" : "hidden"}>
            <span className="text-xs uppercase tracking-wide text-muted-foreground">Entregar cupón</span>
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
        </div>

        <div className="border-t border-border pt-5">
          <div className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">Historial de compras</div>
          {loadingHistorial ? (
            <p className="text-sm text-muted-foreground">Cargando…</p>
          ) : ventasCliente.length === 0 && ticketsVencidos.length === 0 && !proximoCobroActivo ? (
            <p className="text-sm text-muted-foreground">Este cliente todavía no tiene compras registradas.</p>
          ) : (
            // min-w-0: DialogContent es un grid (ver dialog.tsx) y sin esto
            // sus hijos no se dejan achicar por debajo del ancho natural de
            // la tabla, empujando TODO el diálogo más ancho — con solo
            // overflow-y-auto en el popup (sin overflow-x explícito), eso
            // termina scrolleando el diálogo completo hacia el costado en
            // vez de solo esta tabla. overflow-x-auto acá adentro contiene
            // el scroll horizontal donde corresponde. Sin límite de alto a
            // propósito (antes max-h-64): que se vean todas las filas de
            // una vez: el popup entero ya tiene su propio tope/scroll
            // vertical (max-h-[calc(100dvh-2rem)] en DialogContent) para
            // historiales muy largos.
            <div className="min-w-0 overflow-x-auto rounded-md border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Fecha</TableHead>
                    <TableHead>Tipo</TableHead>
                    <TableHead>Precio</TableHead>
                    <TableHead>Descuento</TableHead>
                    <TableHead>Pagó</TableHead>
                    <TableHead>Origen</TableHead>
                    <TableHead>Método</TableHead>
                    <TableHead>Comprobante</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {proximoCobroActivo && (
                    <TableRow className="text-muted-foreground">
                      <TableCell className="whitespace-nowrap">{fmtDate(proximoCobroActivo)}</TableCell>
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
                        <TableRow key={`vencidos-${v.lote}-${v.fecha}`} className="text-muted-foreground">
                          <TableCell className="whitespace-nowrap">{fmtDate(v.fecha)}</TableCell>
                          <TableCell className="whitespace-nowrap" title={v.lote}>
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
                      <TableRow key={v.id}>
                        <TableCell className="whitespace-nowrap">{fmtDate(v.fecha)}</TableCell>
                        <TableCell className="whitespace-nowrap" title={v.notas || undefined}>
                          {v.tipo}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">{fmtCLP(desglose.precioLista)}</TableCell>
                        <TableCell
                          className="whitespace-nowrap"
                          title={desglose.cuponCodigo ? `Código ${desglose.cuponCodigo}${desglose.motivo ? ` · ${desglose.motivo}` : ""}` : undefined}
                        >
                          {desglose.descuento > 0 ? (
                            <>
                              <div>{`−${fmtCLP(desglose.descuento)}`}</div>
                              {desglose.motivo && (
                                <div className="mt-0.5 whitespace-normal text-[11px] font-normal leading-snug text-muted-foreground">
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
                        <TableCell className="whitespace-nowrap font-medium">{fmtCLP(desglose.total)}</TableCell>
                        <TableCell className="whitespace-nowrap">{v.creadoPor || "-"}</TableCell>
                        <TableCell className="whitespace-nowrap capitalize">{v.metodoPago || "-"}</TableCell>
                        <TableCell>
                          {detalle ? (
                            <span title={`${detalle.origen === "webpay" ? "Webpay" : "Oneclick"} · buyOrder ${detalle.buyOrder}`}>
                              {detalle.authorizationCode || "-"} {detalle.responseCode === 0 ? "✓" : "✗"}
                            </span>
                          ) : (
                            v.voucher || "-"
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
                              <span className="text-xs text-muted-foreground">Reembolsada</span>
                            ) : reembolsoAbierto === v.id ? (
                              (() => {
                                const montoNum = Number(montoReembolso);
                                const montoValido = Number.isInteger(montoNum) && montoNum > 0 && montoNum <= (v.precio || 0);
                                return (
                                  <div className="flex items-center gap-2">
                                    <input
                                      className="h-8 w-48 rounded-md border border-border bg-transparent px-2 text-sm"
                                      placeholder="Motivo del reembolso"
                                      value={motivoReembolso}
                                      onChange={(e) => setMotivoReembolso(e.target.value)}
                                      disabled={reembolsando}
                                      autoFocus
                                    />
                                    <input
                                      type="number"
                                      className="h-8 w-28 rounded-md border border-border bg-transparent px-2 text-sm"
                                      title="Monto a devolver (puede ser parcial)"
                                      min={1}
                                      max={v.precio || 0}
                                      value={montoReembolso}
                                      onChange={(e) => setMontoReembolso(e.target.value)}
                                      disabled={reembolsando}
                                    />
                                    {TIPOS_VENTA_PLAN.has(v.tipo) && (
                                      <label className="flex items-center gap-1.5 text-xs" title="Le resta al cliente el mes que dio esta compra">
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
                                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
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
          {errReembolso && <p className="mt-2 text-sm text-destructive">{errReembolso}</p>}
          {comprobanteReembolso && (
            <div className="mt-3 rounded-md border border-border">
              <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
                <span className="text-sm font-medium">Comprobante de devolución</span>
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
              <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
                <input
                  type="email"
                  className="h-8 w-64 max-w-full rounded-md border border-border bg-transparent px-2 text-sm"
                  placeholder="correo@cliente.cl"
                  value={correoComprobante}
                  onChange={(e) => setCorreoComprobante(e.target.value)}
                  disabled={enviandoComprobante}
                />
                <Button size="sm" variant="outline" onClick={reenviarComprobante} disabled={enviandoComprobante || !correoComprobante.trim()}>
                  {enviandoComprobante ? "Enviando…" : "Reenviar por correo"}
                </Button>
                {avisoComprobante && (
                  <span className={`text-xs ${avisoComprobante.ok ? "text-muted-foreground" : "text-destructive"}`}>{avisoComprobante.texto}</span>
                )}
              </div>
              )}
              <iframe
                key={comprobanteReembolso.ventaId}
                ref={iframeComprobante}
                title="Comprobante de devolución"
                srcDoc={comprobanteReembolso.html}
                sandbox="allow-modals allow-same-origin"
                className="h-[560px] w-full rounded-b-md bg-white"
              />
            </div>
          )}
        </div>

        <AdjuntosCliente key={c.id} clienteId={c.id} email={cliente.email} />

        {comentariosLibro.length > 0 && (
          <div className="border-t border-border pt-5">
            <div className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">Libro de reclamos y sugerencias</div>
            <div className="space-y-2 text-sm">
              {comentariosLibro.map((com) => (
                <div key={com.id} className="rounded-md border border-border p-3">
                  <div className="mb-1 flex items-center justify-between gap-3">
                    <span className="font-medium">{TIPO_LIBRO_LABELS[com.tipo]}</span>
                    <span className="text-xs text-muted-foreground">{fmtDate(com.creadoEn)}</span>
                  </div>
                  <p className="whitespace-pre-wrap">{com.mensaje}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        <RecorridoCliente cliente={c} />

        <DialogFooter className="-mx-6 -mb-6 rounded-b-2xl">
          <Button variant="ghost" onClick={cerrar}>
            Cerrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
