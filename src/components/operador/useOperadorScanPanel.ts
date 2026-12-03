"use client";

import { useEffect, useState, type RefObject } from "react";
import { useApp } from "@/context/AppContext";
import {
  MSG_TICKET_YA_PASO_HOY,
  PATENTE_FORMATO_MSG,
  ahoraEnSantiago,
  patenteYaPasoHoy,
  dentroDeHorarioOperador,
  esExentoHorarioOperador,
  esExentoValidacionRegistroOperador,
  findClient,
  fmtTelefono,
  isValidPatente,
  normPlate,
  esAdministracionOGerencia,
  puedeRegistrarIngresos,
  cuponDescuentoDePatente,
  descuentoNoUsableHoy,
  patenteAutorizadaParaCupon,
  resolverDescuento,
  restriccionDeUso,
  ticketsVigentesDePatente,
  uid,
} from "@/lib/helpers";
import { registrarIngresoCupon } from "@/lib/logic";
import { buscarCuponPorCodigo, obtenerOperadorIngresos } from "@/lib/serverActions";
import type { Cliente, Cupon } from "@/types";
import { validarQuickAddCliente } from "./validarQuickAdd";
import { conReglaVigente, loteYaCanjeadoPor } from "./reglaVigente";

/** Refresco del reloj del bloqueo horario: no necesita mayor precisión que
 * "dentro del minuto", así que 30s alcanza sin recalcular en cada render. */
const INTERVALO_RELOJ_MS = 30_000;

/** Cada cuánto el mesón relee quién es el operador en turno. */
const INTERVALO_OPERADOR_TURNO_MS = 30_000;

/** El teléfono parte con el prefijo puesto, igual que en el alta rápida de
 * "patente no registrada" (ver OperadorNotFoundResult). */
const DATOS_CLIENTE_VACIOS = { nombre: "", telefono: "+569", email: "", vehiculo: "" };

// Las fotos de la cámara del celular en resolución completa suelen pesar
// 5-12 MB, y Plate Recognizer (Snapshot Cloud) rechaza cualquier imagen de
// más de 3 MB — eso se ve igual que "no detectó ninguna patente", así que
// se achica la imagen en el navegador antes de mandarla. De paso normaliza
// el formato a JPEG (algunos celulares capturan en HEIC).
async function comprimirImagen(file: File, ladoMax = 1600, calidad = 0.85): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  let { width, height } = bitmap;
  if (width > ladoMax || height > ladoMax) {
    const escala = ladoMax / Math.max(width, height);
    width = Math.round(width * escala);
    height = Math.round(height * escala);
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No se pudo procesar la imagen");
  ctx.drawImage(bitmap, 0, 0, width, height);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("No se pudo procesar la imagen"))), "image/jpeg", calidad);
  });
}

type ScanPanelRefs = {
  plateInputRef: RefObject<HTMLInputElement | null>;
  codigoCuponRef: RefObject<HTMLInputElement | null>;
};

// Lógica del panel "Validar patente" del Operador: bloqueo por horario,
// escaneo de patente por foto, canje de cupón de entrada y validación de
// código de descuento — todo lo que antecede a mostrar OperadorResult.
// fotoPatenteRef no entra acá: solo se usa en el JSX (ref del <input
// type="file"> oculto y su botón "Escanear"), nunca dentro de esta lógica.
export function useOperadorScanPanel(refs: ScanPanelRefs) {
  const { data, ui, commit, patchUi, aplicarLocal, asegurarHistorialCliente } = useApp();
  const { plateInputRef, codigoCuponRef } = refs;
  const [cuponErr, setCuponErr] = useState<{ msg: string; ok: boolean } | null>(null);
  const [plateErr, setPlateErr] = useState("");
  const [escaneando, setEscaneando] = useState(false);
  // Código de descuento ya validado en "Validar": a diferencia de un cupón de
  // entrada (que se canjea de inmediato acá), un descuento recién se consume
  // al cobrar el lavado único (ver OperadorNotFoundResult), así que se pasa
  // hacia abajo para que el operador no tenga que volver a tipearlo ahí.
  const [codigoDescuento, setCodigoDescuento] = useState("");
  // Canje frenado a la espera de los datos del cliente: el cupón ya pasó
  // todas sus validaciones, pero la patente no tiene ficha (ver canjearCupon).
  // `disponibles` viene solo cuando el ticket se detectó por la patente, sin
  // tipear código (ver ticketDeFlotaSinFicha): cuántos le quedan a ese auto.
  const [cuponPendiente, setCuponPendiente] = useState<{ cupon: Cupon; patente: string; disponibles?: number } | null>(null);
  const [datosCliente, setDatosCliente] = useState(DATOS_CLIENTE_VACIOS);

  // Bloqueo horario del registro de vehículos (ver ConfigTab → "Horario de
  // registro"). El backstop real vive en insertIngresos (@/lib/serverActions) — esto es
  // solo para no ofrecerle al operador un flujo que el servidor va a
  // rechazar. Se usa ahoraEnSantiago() en vez de `new Date()` porque esto
  // corre en el navegador del operador: si el reloj/zona horaria del celular
  // o tablet no está bien puesto en America/Santiago, comparar contra la
  // hora local del dispositivo bloquea el panel aunque sea horario normal
  // (mismo motivo por el que insertIngresos usa ahoraEnSantiago() en vez de
  // confiar en la hora del servidor). `ahora` se refresca solo (no en cada
  // render) para que el bloqueo se levante/active solo al cruzar la hora
  // configurada, sin que el operador tenga que recargar la página.
  const [ahora, setAhora] = useState(() => ahoraEnSantiago());
  useEffect(() => {
    const id = setInterval(() => setAhora(ahoraEnSantiago()), INTERVALO_RELOJ_MS);
    return () => clearInterval(id);
  }, []);
  const exento = esExentoHorarioOperador(ui.perfilActual?.modulos || [], ui.perfilActual?.nombre);
  const bloqueado = !exento && !dentroDeHorarioOperador(data.config, ahora);

  // Operador en turno (ver "Operador en turno" en el hub): si Gerencia o
  // Administración dejaron a otros operadores registrando ingresos, este mesón
  // muestra el aviso en vez del panel. El backstop real es insertIngresos;
  // esto se relee cada tanto para que el cambio de turno llegue sin recargar.
  // undefined = todavía no se sabe: no se muestra el panel hasta la primera
  // lectura, para que un operador fuera de turno no alcance a registrar.
  // Gerencia y Administración registran siempre: no consultan.
  const siempreRegistra = esAdministracionOGerencia(ui.perfilActual?.nombre);
  const [habilitados, setHabilitados] = useState<string[] | null | undefined>(undefined);
  useEffect(() => {
    if (siempreRegistra) return;
    let vivo = true;
    const leer = () =>
      obtenerOperadorIngresos()
        .then((r) => {
          if (!vivo) return;
          // Si la lectura falla se deja registrar (el servidor manda), pero
          // sin tapar un turno ya conocido.
          setHabilitados((prev) => (r ? r.perfilIds : prev === undefined ? null : prev));
        })
        .catch(() => {
          if (vivo) setHabilitados((prev) => (prev === undefined ? null : prev));
        });
    leer();
    const id = setInterval(() => {
      if (!document.hidden) leer();
    }, INTERVALO_OPERADOR_TURNO_MS);
    return () => {
      vivo = false;
      clearInterval(id);
    };
  }, [siempreRegistra]);
  const turnoCargando = !siempreRegistra && habilitados === undefined;
  const fueraDeTurno =
    !siempreRegistra && !puedeRegistrarIngresos(ui.perfilActual?.id, ui.perfilActual?.nombre, habilitados ?? null);
  // Nombres de quienes sí registran, para decírselo al que quedó fuera.
  const operadoresEnTurno = (habilitados ?? []).flatMap((id) => data.perfiles.find((p) => p.id === id)?.nombre ?? []);

  // El cupón de un código, buscándolo en la base cuando no está en la copia
  // del mesón. loadCore trae los cupones vivos y los usados hace poco (ver
  // cuponesEnMemoriaWhere), así que sin esto un código viejo —o uno emitido
  // hace un instante en otra máquina— salía como "Código no encontrado" y el
  // operador no tenía forma de atender al cliente que lo traía en la mano.
  // Devuelve además la lista con el cupón adentro, porque las validaciones de
  // abajo (resolverDescuento, descuentos del lote) recorren la lista y `data`
  // todavía no refleja el aplicarLocal de este mismo tick.
  const buscarCupon = async (codigo: string): Promise<{ cupon?: Cupon; lista: Cupon[] }> => {
    const enMemoria = data.cupones.find((c) => c.codigo === codigo);
    if (enMemoria) return { cupon: enMemoria, lista: data.cupones };
    const delServidor = await buscarCuponPorCodigo(codigo).catch(() => null);
    if (!delServidor) return { lista: data.cupones };
    aplicarLocal((actual) => ({
      cupones: [delServidor, ...actual.cupones.filter((c) => c.id !== delServidor.id)],
    }));
    return { cupon: delServidor, lista: [delServidor, ...data.cupones.filter((c) => c.id !== delServidor.id)] };
  };

  const clearPlate = () => {
    if (plateInputRef.current) plateInputRef.current.value = "";
    if (codigoCuponRef.current) codigoCuponRef.current.value = "";
    setCodigoDescuento("");
    setCuponPendiente(null);
    setDatosCliente(DATOS_CLIENTE_VACIOS);
  };

  const canjearCupon = async () => {
    const codigo = (codigoCuponRef.current?.value.trim() || "").toUpperCase();
    const patente = normPlate(plateInputRef.current?.value || "");
    if (!codigo || !patente) {
      setCuponErr({ msg: "Ingresa la patente arriba y el código del cupón", ok: false });
      return;
    }
    if (!isValidPatente(patente)) {
      setCuponErr({ msg: PATENTE_FORMATO_MSG, ok: false });
      return;
    }
    const { cupon: encontrado, lista: cuponesConEste } = await buscarCupon(codigo);
    if (!encontrado) {
      setCuponErr({ msg: "Código no encontrado", ok: false });
      return;
    }
    const cupon = await conReglaVigente(encontrado);
    if (cupon.tipo === "descuento") {
      setCuponErr({ msg: "Este código es un descuento: ingrésalo al cobrar el lavado (patente no encontrada), no acá", ok: false });
      return;
    }
    if (cupon.usado) {
      setCuponErr({ msg: "Este cupón ya fue usado", ok: false });
      return;
    }
    if (new Date(cupon.fechaCaducidad) < new Date()) {
      setCuponErr({ msg: "Este cupón está caducado", ok: false });
      return;
    }
    const restriccion = restriccionDeUso(cupon);
    if (restriccion) {
      setCuponErr({ msg: restriccion, ok: false });
      return;
    }
    if (!patenteAutorizadaParaCupon(cupon, patente)) {
      setCuponErr({ msg: "Este ticket fue contratado para otra patente", ok: false });
      return;
    }
    if (patenteYaPasoHoy(data.ingresos, patente)) {
      setCuponErr({ msg: MSG_TICKET_YA_PASO_HOY, ok: false });
      return;
    }
    const yaCanjeadoDelLote = await loteYaCanjeadoPor(cupon, patente, cuponesConEste);
    if (yaCanjeadoDelLote) {
      setCuponErr({
        msg: `Esta patente ya canjeó un cupón de "${cupon.nombreLote}" (código ${yaCanjeadoDelLote.codigo}): este lote es de un cupón por patente`,
        ok: false,
      });
      return;
    }

    // Un cupón no puede entrar como un auto anónimo: si la patente no tiene
    // ficha, el canje queda en espera hasta que el operador registre al
    // cliente (ver canjearConClienteNuevo). Justamente para eso se reparten
    // los cupones de cortesía — si no queda el dato, no hay a quién volver a
    // contactar.
    const cliente = findClient(data.clientes, patente);
    if (!cliente) {
      setCuponPendiente({ cupon, patente });
      setCuponErr({ msg: `La patente ${patente} no está registrada: completa los datos del cliente para canjear el cupón`, ok: false });
      return;
    }
    if (cliente.nonGrato) {
      setCuponErr({ msg: "Cliente non grato: no puede pasar, ni con ticket", ok: false });
      return;
    }
    await registrarCanje(cupon, cliente, data.clientes);
  };

  // Escribe el canje (cupón usado + ingreso ligado a la ficha, ver
  // registrarIngresoCupon). `clientes` viaja aparte porque cuando el cliente
  // se acaba de crear todavía no está en data.clientes.
  const registrarCanje = async (cupon: Cupon, cliente: Cliente, clientes: Cliente[]) => {
    const ok = await commit(registrarIngresoCupon({ ...data, clientes }, cliente, cupon, ui.perfilActual?.nombre));
    if (!ok) {
      setCuponErr({ msg: "No se pudo registrar el canje (sin conexión). Intenta de nuevo.", ok: false });
      return;
    }
    setCuponErr({ msg: `Cupón canjeado para ${cliente.patente} · ${cliente.nombre} (${cupon.nombreLote})`, ok: true });
    clearPlate();
  };

  // Registra al cliente nuevo y recién ahí canjea, en un solo commit. Se pide
  // lo mismo que en el alta rápida de "patente no registrada" (Nombre y
  // Teléfono obligatorios, ver validarQuickAddCliente) para no tener dos
  // criterios distintos de "ficha mínima" en el mismo módulo; el correo y el
  // vehículo quedan opcionales pero se piden igual.
  const canjearConClienteNuevo = async () => {
    if (!cuponPendiente) return;
    const validado = validarQuickAddCliente({
      nombreRaw: datosCliente.nombre,
      telefonoRaw: datosCliente.telefono,
      emailRaw: datosCliente.email,
      exentoValidacion: esExentoValidacionRegistroOperador(ui.perfilActual?.modulos || [], ui.perfilActual?.nombre),
      tipoCliente: "unico",
      tipoDocumento: "Boleta",
      razonSocialRaw: "",
      rutRaw: "",
      direccionRaw: "",
      giroRaw: "",
    });
    if (!validado.ok) {
      setCuponErr({ msg: validado.error, ok: false });
      return;
    }
    const nuevo: Cliente = {
      id: uid(),
      nombre: validado.nombre,
      telefono: validado.telefono,
      email: validado.email,
      vehiculo: datosCliente.vehiculo.trim(),
      patente: cuponPendiente.patente,
      plan: "",
      vencimiento: null,
      origen: "LOCAL",
      visitas: 0,
      creadoEn: new Date().toISOString(),
      creadoPor: ui.perfilActual?.nombre || "",
    };
    await registrarCanje(cuponPendiente.cupon, nuevo, [...data.clientes, nuevo]);
  };

  // Patente sin ficha que está en la lista autorizada de un lote de tickets
  // (Pack de Tickets B2B con flota): se le ofrece al tiro el ticket que vence
  // antes, sin que el operador tenga que pedir el código. Mismo canje que
  // tipear el código (canjearCupon): se valida contra la regla vigente en la
  // base y queda esperando los datos del cliente. true = se hizo cargo.
  const ticketDeFlotaSinFicha = async (patente: string): Promise<boolean> => {
    const candidatos = ticketsVigentesDePatente(data.cupones, patente);
    const canjeados = await Promise.all(candidatos.map((t) => loteYaCanjeadoPor(t, patente, data.cupones)));
    const vivos = candidatos.filter((_, i) => !canjeados[i]);
    // Los que hoy no sirven (todavía no empiezan o no es su día) no se
    // ofrecen: se le dice al operador desde cuándo, para que se lo cuente.
    const tickets = vivos.filter((t) => !restriccionDeUso(t));
    if (!tickets.length) {
      if (vivos.length) setCuponErr({ msg: restriccionDeUso(vivos[0])!, ok: false });
      return false;
    }
    if (patenteYaPasoHoy(data.ingresos, patente)) {
      // Se avisa, pero sigue al resultado normal: igual puede pagar un lavado.
      setCuponErr({ msg: `${MSG_TICKET_YA_PASO_HOY} (le quedan ${tickets.length} ticket${tickets.length === 1 ? "" : "s"})`, ok: false });
      return false;
    }
    // El primero que la regla vigente en la base todavía autoriza (el dueño
    // pudo sacar la patente de algún ticket desde Mi Cuenta).
    let cupon: Cupon | undefined;
    for (const t of tickets) {
      const vigente = await conReglaVigente(t);
      if (patenteAutorizadaParaCupon(vigente, patente)) {
        cupon = vigente;
        break;
      }
    }
    if (!cupon) return false;
    patchUi({ operResult: null });
    setCuponPendiente({ cupon, patente, disponibles: tickets.length });
    setCuponErr({
      msg: `La patente ${patente} tiene ${tickets.length === 1 ? "1 ticket disponible" : `${tickets.length} tickets disponibles`}: completa los datos del cliente para usar uno`,
      ok: true,
    });
    return true;
  };

  const doValidate = async () => {
    const plate = plateInputRef.current?.value.trim();
    if (!plate) return;
    if (!isValidPatente(plate)) {
      setPlateErr(PATENTE_FORMATO_MSG);
      return;
    }
    setPlateErr("");
    // Un canje esperando datos de otra patente no puede quedar colgado abajo.
    setCuponPendiente(null);
    const codigo = (codigoCuponRef.current?.value.trim() || "").toUpperCase();
    // Se busca en la base si no está en memoria (ver buscarCupon): la copia del
    // mesón ya no trae los cupones viejos.
    const { cupon, lista: cuponesConEste } = codigo ? await buscarCupon(codigo) : { cupon: undefined, lista: data.cupones };
    // Un código de cupón de entrada (o uno inexistente/inválido) se resuelve
    // de inmediato acá, sin buscar el cliente: son caminos excluyentes para
    // la misma patente. Un código de descuento en cambio no se consume
    // ahora — solo se valida y se deja listo para aplicarlo al cobrar el
    // lavado único (ver OperadorNotFoundResult), así que sigue de largo a la
    // búsqueda normal del cliente.
    if (codigo && cupon?.tipo !== "descuento") {
      canjearCupon();
      return;
    }
    if (codigo) {
      const resultado = resolverDescuento(codigo, normPlate(plate), cuponesConEste, data.clientes);
      if (!resultado.ok) {
        setCuponErr({ msg: resultado.msg, ok: false });
        setCodigoDescuento("");
        return;
      }
      setCuponErr({ msg: "Código de descuento válido para esta patente", ok: true });
      setCodigoDescuento(codigo);
    } else {
      // Sin código tipeado, se busca igual un descuento generado por una
      // regla de WhatsApp para esta patente (ver @/lib/whatsapp/reglas): se
      // reconoce solo por patente, el cliente no necesita mostrar ni tipear
      // ningún código (a diferencia del cupón de entrada de arriba).
      const patente = normPlate(plate);
      const autoDescuento = cuponDescuentoDePatente(data.cupones, patente, "local");
      if (autoDescuento) {
        setCuponErr({ msg: "Descuento vigente detectado para esta patente", ok: true });
        setCodigoDescuento(autoDescuento.codigo);
      } else {
        // Tiene uno pero hoy no sirve: se dice por qué, para contárselo.
        const noHoy = descuentoNoUsableHoy(data.cupones, patente);
        setCuponErr(noHoy ? { msg: noHoy.motivo, ok: false } : null);
        setCodigoDescuento("");
      }
    }
    const c = findClient(data.clientes, plate);
    // Con ficha, sus tickets ya salen en el resultado (ver ticketsPatente en
    // useOperadorFoundResult). Sin ficha, se buscan acá.
    if (!c && !codigo && (await ticketDeFlotaSinFicha(normPlate(plate)))) return;
    // Su historial completo ANTES de mostrar el resultado, no después: lo que
    // se pinta ahí decide plata (pases que le quedan en el ciclo, bloqueo de
    // reingreso, precio del lavado, ofertas de plan) y todo eso se calcula
    // sobre sus ventas e ingresos. Con la ventana del login (ver
    // loadHistorial) un cliente con los pases agotados a mitad de ciclo
    // aparecería con pases disponibles. Si falla la consulta se sigue igual:
    // el servidor vuelve a validar al registrar el ingreso.
    if (c) await asegurarHistorialCliente(c.id).catch(() => {});
    patchUi({ operResult: c ? { found: true, cliente: c } : { found: false, plate } });
  };

  // Atajo, no reemplazo: si la lectura falla o no encuentra nada, el
  // operador sigue escribiendo la patente a mano con normalidad. El
  // resultado se deja en el input para que lo revise/corrija antes de
  // tocar "Validar" — el reconocimiento nunca es 100% confiable.
  const escanearPatente = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setPlateErr("");
    setEscaneando(true);
    try {
      // La compresión es "best effort": si falla en algún celular puntual,
      // se manda la foto tal cual en vez de cortar todo el flujo acá.
      let imagen: Blob = file;
      try {
        imagen = await comprimirImagen(file);
      } catch (errCompresion) {
        console.error("No se pudo comprimir la foto, se manda sin comprimir", errCompresion);
      }

      const formData = new FormData();
      formData.append("imagen", imagen, "patente.jpg");

      let res: Response;
      try {
        res = await fetch("/api/reconocer-patente", { method: "POST", body: formData });
      } catch (errRed) {
        console.error("Fetch a /api/reconocer-patente falló", errRed);
        setPlateErr("Sin conexión a internet. Escribe la patente a mano.");
        return;
      }

      let json: { patente?: string | null; error?: string };
      try {
        json = await res.json();
      } catch (errJson) {
        console.error("Respuesta no-JSON de /api/reconocer-patente", res.status, errJson);
        setPlateErr(`El servidor respondió con un error (${res.status}). Escribe la patente a mano.`);
        return;
      }

      if (!res.ok) {
        setPlateErr(`${json.error || "No se pudo leer la patente"}. Escríbela a mano.`);
        return;
      }
      if (!json.patente) {
        setPlateErr("No se detectó ninguna patente. Acércate más y que quede bien iluminada, o escríbela a mano.");
        return;
      }
      if (plateInputRef.current) {
        plateInputRef.current.value = json.patente;
        plateInputRef.current.focus();
      }
    } finally {
      setEscaneando(false);
    }
  };

  return {
    cfg: data.config,
    bloqueado,
    fueraDeTurno,
    turnoCargando,
    operadoresEnTurno,
    cuponErr,
    plateErr,
    escaneando,
    codigoDescuento,
    cuponPendiente,
    datosCliente,
    setDatosCliente,
    onTelefonoBlur: () => setDatosCliente((d) => (d.telefono.trim() ? { ...d, telefono: fmtTelefono(d.telefono) } : d)),
    cancelarCanjePendiente: () => {
      // El ticket detectado por patente no lo pidió nadie: si no lo quiere
      // usar, sigue al resultado normal de patente no registrada.
      if (cuponPendiente?.disponibles) patchUi({ operResult: { found: false, plate: cuponPendiente.patente } });
      setCuponPendiente(null);
      setDatosCliente(DATOS_CLIENTE_VACIOS);
      setCuponErr(null);
    },
    canjearConClienteNuevo,
    clearPlate,
    doValidate,
    escanearPatente,
  };
}
