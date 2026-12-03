import "server-only";

import { and, asc, desc, eq, gte, inArray, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  alertasMantencion,
  bloqueosAgenda,
  cartolaMovimientos,
  categoriasGasto,
  categoriasIngreso,
  categoriasInsumo,
  categoriasProducto,
  cierresCaja,
  citaServicios,
  citas,
  clientes,
  config,
  cupones,
  destinosInventario,
  contratosFuncionario,
  empresas,
  horariosAgenda,
  ingresos,
  insumos,
  maquinarias,
  planesMantencion,
  movimientosContables,
  movimientosInventario,
  perfiles,
  plantillasCorreo,
  plantillasWhatsapp,
  precios,
  preciosTamano,
  productos,
  proveedores,
  registrosMantencion,
  reglasConciliacion,
  reglasCorreo,
  marcasAsistencia,
  reglasWhatsapp,
  servicios,
  tareasTurno,
  tareasTurnoHechas,
  reglasOperador,
  turnosFuncionario,
  ventas,
} from "@/db/schema";
import {
  CATEGORIAS_GASTO_DEFAULT,
  CATEGORIAS_INGRESO_DEFAULT,
  CONFIG_DEFAULT,
  desdeHaceDias,
  DIAS_HISTORIAL_INICIAL,
  PERFILES_DEFAULT,
  PLANTILLAS_CORREO_DEFAULT,
  PLANTILLAS_WHATSAPP_DEFAULT,
  PRECIOS_DEFAULT,
  PRECIOS_TAMANO_DEFAULT,
  recalcularVisitasClientes,
  SERVICIOS_DEFAULT,
} from "@/lib/helpers";
import type { AppData } from "@/types";
import { bloqueoAgendaFromRow, citaFromRow, horarioAgendaFromRow } from "./agenda";
import { cartolaMovimientoFromRow, categoriaGastoFromRow, categoriaIngresoFromRow, movimientoFromRow, reglaConciliacionFromRow } from "./contabilidad";
import { cierreCajaFromRow } from "./cierre";
import { clienteFromRow, getClientesByIds } from "./clientes";
import { configFromRow } from "./config";
import { cuponesDeCliente, cuponFromRow } from "./cupones";
import { empresaFromRow } from "./empresas";
import {
  contratoFuncionarioFromRow,
  reglaOperadorFromRow,
  marcaAsistenciaFromRow,
  tareaTurnoFromRow,
  tareaTurnoHechaFromRow,
  turnoFuncionarioFromRow,
} from "./funcionario";
import { ingresoFromRow } from "./ingresos";
import { categoriaInsumoFromRow, insumoFromRow } from "./inventario/insumos";
import { destinoInventarioFromRow, movimientoInventarioFromRow } from "./inventario/destinos";
import { categoriaProductoFromRow, productoFromRow } from "./inventario/productos";
import { proveedorFromRow } from "./inventario/proveedores";
import { alertaMantencionFromRow, maquinariaFromRow, planMantencionFromRow, registroMantencionFromRow } from "./mantencion";
import { plantillaCorreoFromRow, reglaCorreoFromRow } from "./mail";
import { perfilPublicoFromRow } from "./perfiles";
import { preciosFromRows, preciosTamanoFromRows } from "./precios";
import { safe, sinClavesVacias } from "./shared";
import { servicioFromRow } from "./servicios";
import { ventaFromRow } from "./ventas";
import { plantillaWhatsappFromRow, reglaWhatsappFromRow } from "./whatsapp";

/** Todo AppData menos las tres tablas de `AppDataHistorial` (ver más abajo). */
export type AppDataCore = Omit<AppData, "ventas" | "ingresos" | "movimientosContables">;

/**
 * `ventas`, `ingresos` y `movimientosContables`: las únicas tablas de
 * AppData que crecen para siempre (una fila más por cada lavado/pago que
 * pasa, todos los días) y ya pesan varios MB en producción — separadas del
 * resto para que AppContext pueda pintar la primera pantalla sin esperarlas.
 * Ver loadCore/loadHistorial y el diagnóstico de performance 2026-08-10.
 *
 * Desde el 2026-12-01 la oleada inicial trae solo DIAS_HISTORIAL_INICIAL días
 * (ver loadHistorial): las pantallas que necesitan más atrás piden su rango
 * con loadHistorialRango, y la ficha de un cliente puntual con
 * loadHistorialCliente. Por eso `cupones` también viaja acá: un rango viejo
 * de ventas necesita los cupones de esas fechas para el desglose
 * precio/descuento (ver desgloseVenta), y loadCore solo trae los vivos.
 */
export type AppDataHistorial = Pick<AppData, "ventas" | "ingresos" | "movimientosContables">;

/** Lo que devuelve loadHistorialRango: el historial del rango pedido más los
 * cupones de esas fechas (ver AppDataHistorial). */
export type AppDataHistorialRango = AppDataHistorial & Pick<AppData, "cupones">;

/** Días hacia atrás de cupones YA USADOS que trae loadCore. Un cupón usado
 * solo se sigue necesitando en memoria para explicar el descuento de un
 * ingreso/venta reciente (ver desgloseVenta/motivoDescuento), así que alcanza
 * con que cubra DIAS_HISTORIAL_INICIAL con holgura. El 63% de la tabla son
 * cupones vencidos sin usar: nadie los mira desde el panel. */
const DIAS_CUPONES_USADOS = 90;

/** Los cupones que el panel necesita tener en memoria: los que todavía se
 * pueden canjear/aplicar (vivos sin usar) y los usados hace poco, que son los
 * que explican el descuento de un ingreso o venta del historial inicial. */
function cuponesEnMemoriaWhere() {
  return or(
    and(eq(cupones.usado, false), sql`${cupones.fechaCaducidad} > now()`),
    gte(cupones.fechaUso, desdeHaceDias(DIAS_CUPONES_USADOS))
  );
}

/**
 * Todo lo que una pantalla necesita para pintar, salvo el historial pesado
 * (ver AppDataHistorial): clientes, catálogos, config, inventario, agenda,
 * etc. Es la oleada "rápida".
 *
 * `clientes` sale acá con visitas/ultimaVisita tal cual están en la columna,
 * que es el valor que mantiene cada ingreso al registrarse. NO se corrigen
 * contra `ingresos`: desde que la oleada pesada trae solo
 * DIAS_HISTORIAL_INICIAL días, recalcularlos contra esa ventana daría un
 * número menor al real (ver recalcularVisitasClientes en
 * @/lib/helpers/clientes). AppContext sí los corrige cuando una pantalla pide
 * el historial completo, que es el único momento en que se puede.
 */
export async function loadCore(): Promise<AppDataCore> {
  const db = getDb();
  const desdeFuncionario = desdeHaceDias(90);
  const [
    clientesRows,
    perfilesRows,
    preciosRows,
    preciosTamanoRows,
    cuponesRows,
    categoriasGastoRows,
    categoriasIngresoRows,
    categoriasProductoRows,
    categoriasInsumoRows,
    empresasRows,
    serviciosRows,
    horariosAgendaRows,
    bloqueosAgendaRows,
    citasRows,
    citaServiciosRows,
    configRows,
    cartolaMovimientosRows,
    reglasConciliacionRows,
    proveedoresRows,
    productosRows,
    insumosRows,
    destinosInventarioRows,
    movimientosInventarioRows,
    maquinariasRows,
    planesMantencionRows,
    registrosMantencionRows,
    alertasMantencionRows,
    plantillasCorreoRows,
    plantillasWhatsappRows,
    reglasCorreoRows,
    reglasWhatsappRows,
    cierresCajaRows,
    turnosFuncionarioRows,
    tareasTurnoRows,
    tareasTurnoHechasRows,
    marcasAsistenciaRows,
    contratosFuncionarioRows,
    reglasOperadorRows,
  ] = await Promise.all([
    // La única SIN safe(): que reviente. `clientes` no es una tabla opcional
    // como las demás — sin ella el panel entero (estadísticas, listas,
    // mensajería) se pinta en cero, que se lee como "el negocio no tiene
    // clientes" en vez de como una falla. Dejándola tirar, AppContext la
    // atrapa y muestra el aviso de conexión, que es lo que ese archivo ya
    // promete ("en vez de un panel con todo en cero"). Pasó de verdad:
    // una columna agregada al schema de drizzle y no a la base (ver
    // scripts/sql/) tiraba 42703 acá y el error se perdía en la consola.
    db.select().from(clientes),
    safe(db.select({ id: perfiles.id, nombre: perfiles.nombre, modulos: perfiles.modulos, icono: perfiles.icono }).from(perfiles)),
    safe(db.select().from(precios)),
    safe(db.select().from(preciosTamano)),
    // Solo los que se pueden usar hoy + los usados hace poco (ver
    // cuponesEnMemoriaWhere): la tabla entera son 21k filas / 14,4 MB, de las
    // que el 63% son cupones vencidos sin usar que ninguna pantalla mira.
    // Quien necesita los viejos (Estadísticas, un rango de Ingresos) los pide
    // con loadHistorialRango.
    safe(db.select().from(cupones).where(cuponesEnMemoriaWhere()).orderBy(desc(cupones.creadoEn))),
    safe(db.select().from(categoriasGasto).orderBy(asc(categoriasGasto.nombre))),
    safe(db.select().from(categoriasIngreso).orderBy(asc(categoriasIngreso.nombre))),
    safe(db.select().from(categoriasProducto).orderBy(asc(categoriasProducto.nombre))),
    safe(db.select().from(categoriasInsumo).orderBy(asc(categoriasInsumo.nombre))),
    safe(db.select().from(empresas).orderBy(asc(empresas.razonSocial))),
    safe(db.select().from(servicios).orderBy(asc(servicios.nombre))),
    safe(db.select().from(horariosAgenda).orderBy(asc(horariosAgenda.diaSemana))),
    safe(db.select().from(bloqueosAgenda).orderBy(asc(bloqueosAgenda.fecha))),
    safe(db.select().from(citas).orderBy(asc(citas.fechaHora))),
    safe(db.select().from(citaServicios)),
    safe(db.select().from(config).limit(1)),
    safe(db.select().from(cartolaMovimientos).orderBy(desc(cartolaMovimientos.fecha))),
    safe(db.select().from(reglasConciliacion).orderBy(asc(reglasConciliacion.id))),
    safe(db.select().from(proveedores).orderBy(asc(proveedores.nombre))),
    safe(db.select().from(productos).orderBy(asc(productos.sku))),
    safe(db.select().from(insumos).orderBy(asc(insumos.nombre))),
    safe(db.select().from(destinosInventario).orderBy(asc(destinosInventario.nombre))),
    safe(db.select().from(movimientosInventario).orderBy(desc(movimientosInventario.fecha))),
    safe(db.select().from(maquinarias).orderBy(asc(maquinarias.nombre))),
    safe(db.select().from(planesMantencion).orderBy(asc(planesMantencion.descripcion))),
    safe(db.select().from(registrosMantencion).orderBy(desc(registrosMantencion.fecha))),
    safe(db.select().from(alertasMantencion).orderBy(asc(alertasMantencion.fechaObjetivo))),
    safe(db.select().from(plantillasCorreo).orderBy(asc(plantillasCorreo.nombre))),
    safe(db.select().from(plantillasWhatsapp).orderBy(asc(plantillasWhatsapp.nombre))),
    safe(db.select().from(reglasCorreo).orderBy(asc(reglasCorreo.nombre))),
    safe(db.select().from(reglasWhatsapp).orderBy(asc(reglasWhatsapp.nombre))),
    safe(db.select().from(cierresCaja).orderBy(desc(cierresCaja.fecha))),
    safe(db.select().from(turnosFuncionario).orderBy(asc(turnosFuncionario.diaSemana))),
    safe(db.select().from(tareasTurno).orderBy(asc(tareasTurno.orden))),
    // Estas dos crecen una fila por día trabajado y por tarea marcada: se
    // traen solo los últimos meses (alcanza para el mes en curso y el
    // anterior, que es lo que se revisa para sueldos/auditoría) en vez de
    // sumarse enteras al peso de AppData como pasó con ingresos/ventas.
    safe(db.select().from(tareasTurnoHechas).where(gte(tareasTurnoHechas.fecha, desdeFuncionario))),
    safe(db.select().from(marcasAsistencia).where(gte(marcasAsistencia.fecha, desdeFuncionario))),
    safe(db.select().from(contratosFuncionario)),
    safe(db.select().from(reglasOperador)),
  ]);

  const perfilesData = perfilesRows.length ? perfilesRows.map(perfilPublicoFromRow) : PERFILES_DEFAULT;
  const preciosData = preciosRows.length ? preciosFromRows(preciosRows) : PRECIOS_DEFAULT;
  const preciosTamanoData = preciosTamanoRows.length ? preciosTamanoFromRows(preciosTamanoRows) : PRECIOS_TAMANO_DEFAULT;
  const categoriasGastoData = categoriasGastoRows.length
    ? categoriasGastoRows.map(categoriaGastoFromRow)
    : CATEGORIAS_GASTO_DEFAULT;
  const categoriasIngresoData = categoriasIngresoRows.length
    ? categoriasIngresoRows.map(categoriaIngresoFromRow)
    : CATEGORIAS_INGRESO_DEFAULT;
  const serviciosData = serviciosRows.length ? serviciosRows.map(servicioFromRow) : SERVICIOS_DEFAULT;
  const configData = configRows.length ? configFromRow(configRows[0]) : CONFIG_DEFAULT;
  const plantillasCorreoData = plantillasCorreoRows.length ? plantillasCorreoRows.map(plantillaCorreoFromRow) : PLANTILLAS_CORREO_DEFAULT;
  const plantillasWhatsappData = plantillasWhatsappRows.length
    ? plantillasWhatsappRows.map(plantillaWhatsappFromRow)
    : PLANTILLAS_WHATSAPP_DEFAULT;

  const servicioIdsPorCita = new Map<string, string[]>();
  for (const cs of citaServiciosRows) {
    const lista = servicioIdsPorCita.get(cs.citaId) ?? [];
    lista.push(cs.servicioId);
    servicioIdsPorCita.set(cs.citaId, lista);
  }

  return sinClavesVacias({
    clientes: clientesRows.map(clienteFromRow),
    perfiles: perfilesData,
    precios: preciosData,
    preciosTamano: preciosTamanoData,
    categoriasGasto: categoriasGastoData,
    categoriasIngreso: categoriasIngresoData,
    categoriasProducto: categoriasProductoRows.map(categoriaProductoFromRow),
    cupones: cuponesRows.map(cuponFromRow),
    empresas: empresasRows.map(empresaFromRow),
    servicios: serviciosData,
    horariosAgenda: horariosAgendaRows.map(horarioAgendaFromRow),
    bloqueosAgenda: bloqueosAgendaRows.map(bloqueoAgendaFromRow),
    citas: citasRows.map((r) => citaFromRow(r, servicioIdsPorCita.get(r.id) ?? [])),
    config: configData,
    cartolaMovimientos: cartolaMovimientosRows.map(cartolaMovimientoFromRow),
    reglasConciliacion: reglasConciliacionRows.map(reglaConciliacionFromRow),
    proveedores: proveedoresRows.map(proveedorFromRow),
    productos: productosRows.map(productoFromRow),
    insumos: insumosRows.map(insumoFromRow),
    categoriasInsumo: categoriasInsumoRows.map(categoriaInsumoFromRow),
    destinosInventario: destinosInventarioRows.map(destinoInventarioFromRow),
    movimientosInventario: movimientosInventarioRows.map(movimientoInventarioFromRow),
    maquinarias: maquinariasRows.map(maquinariaFromRow),
    planesMantencion: planesMantencionRows.map(planMantencionFromRow),
    registrosMantencion: registrosMantencionRows.map(registroMantencionFromRow),
    alertasMantencion: alertasMantencionRows.map(alertaMantencionFromRow),
    plantillasCorreo: plantillasCorreoData,
    reglasCorreo: reglasCorreoRows.map(reglaCorreoFromRow),
    plantillasWhatsapp: plantillasWhatsappData,
    reglasWhatsapp: reglasWhatsappRows.map(reglaWhatsappFromRow),
    cierresCaja: cierresCajaRows.map(cierreCajaFromRow),
    turnosFuncionario: turnosFuncionarioRows.map(turnoFuncionarioFromRow),
    tareasTurno: tareasTurnoRows.map(tareaTurnoFromRow),
    tareasTurnoHechas: tareasTurnoHechasRows.map(tareaTurnoHechaFromRow),
    marcasAsistencia: marcasAsistenciaRows.map(marcaAsistenciaFromRow),
    contratosFuncionario: contratosFuncionarioRows.map(contratoFuncionarioFromRow),
    reglasOperador: reglasOperadorRows.map(reglaOperadorFromRow),
  });
}

/**
 * La oleada "pesada" — ver AppDataHistorial. Se dispara en paralelo con
 * loadCore(), no después, y trae solo los últimos DIAS_HISTORIAL_INICIAL días:
 * enteras pesaban 23,4 MB (ventas 10,1 + movimientos 7,6 + ingresos 5,7) y lo
 * único que necesita el panel recién abierto es el día/mes en curso.
 */
export async function loadHistorial(): Promise<AppDataHistorial> {
  return loadHistorialDesde(desdeHaceDias(DIAS_HISTORIAL_INICIAL));
}

/** `desde` = null trae todo el historial. */
async function loadHistorialDesde(desde: string | null): Promise<AppDataHistorial> {
  const db = getDb();
  const [ingresosRows, ventasRows, movimientosRows] = await Promise.all([
    safe(db.select().from(ingresos).where(desde ? gte(ingresos.fecha, desde) : undefined).orderBy(desc(ingresos.fecha))),
    safe(db.select().from(ventas).where(desde ? gte(ventas.fecha, desde) : undefined).orderBy(desc(ventas.fecha))),
    safe(
      db
        .select()
        .from(movimientosContables)
        .where(desde ? gte(movimientosContables.fecha, desde) : undefined)
        .orderBy(desc(movimientosContables.fecha))
    ),
  ]);

  return sinClavesVacias({
    ingresos: ingresosRows.map(ingresoFromRow),
    ventas: ventasRows.map(ventaFromRow),
    movimientosContables: movimientosRows.map(movimientoFromRow),
  });
}

/**
 * El historial desde `desde` (null = desde siempre) para las pantallas que
 * miran más atrás que el login: Contabilidad, EERR, Estadísticas, el filtro de
 * fechas del historial de Ingresos, el Cierre de Caja de un día pasado.
 *
 * Trae además los cupones de esa ventana, que el historial inicial no tiene:
 * sin ellos una venta vieja con descuento se pinta sin el precio de lista ni
 * el motivo (ver desgloseVenta / motivoDescuento), y Estadísticas no podría
 * contar tickets ni referidos del período. Se consideran "de la ventana" los
 * emitidos, usados o vigentes dentro de ella — cualquier cupón que una venta o
 * un ingreso de esas fechas pueda nombrar.
 */
export async function loadHistorialRango(desde: string | null): Promise<AppDataHistorialRango> {
  const db = getDb();
  const [historial, cuponesRows] = await Promise.all([
    loadHistorialDesde(desde),
    safe(
      db
        .select()
        .from(cupones)
        .where(
          desde
            ? or(gte(cupones.creadoEn, desde), gte(cupones.fechaUso, desde), gte(cupones.fechaCaducidad, desde))
            : undefined
        )
        .orderBy(desc(cupones.creadoEn))
    ),
  ]);
  return sinClavesVacias({ ...historial, cupones: cuponesRows.map(cuponFromRow) });
}

/** Lo que devuelve loadHistorialCliente. */
export type AppDataHistorialCliente = Pick<AppData, "ventas" | "ingresos" | "cupones">;

/**
 * Todas las ventas, ingresos y cupones de UN cliente, sin recorte de fecha.
 * Las decisiones que el mesón y la ficha toman sobre un cliente miran su
 * historial completo —pases gastados en el ciclo, ofertas de plan, visitas
 * desde que contrató, tickets que se le vencieron, amigos que usaron su código—
 * y equivocarse ahí regala o cobra un lavado, así que no se resuelven con la
 * ventana de DIAS_HISTORIAL_INICIAL. Mismo criterio y mismo tamaño de consulta
 * que calcularOfertasPlanDeCliente (ver ./ofertasPlan).
 */
export async function loadHistorialCliente(clienteId: string): Promise<AppDataHistorialCliente> {
  const db = getDb();
  const [cliente] = await getClientesByIds([clienteId]);
  const [ventasRows, ingresosRows, cuponesCliente] = await Promise.all([
    safe(db.select().from(ventas).where(inArray(ventas.clienteId, [clienteId])).orderBy(desc(ventas.fecha))),
    safe(db.select().from(ingresos).where(inArray(ingresos.clienteId, [clienteId])).orderBy(desc(ingresos.fecha))),
    cliente ? cuponesDeCliente(cliente).catch(() => []) : Promise.resolve([]),
  ]);
  return sinClavesVacias({
    ventas: ventasRows.map(ventaFromRow),
    ingresos: ingresosRows.map(ingresoFromRow),
    cupones: cuponesCliente,
  });
}

/**
 * Dónde se usó un código: las ventas y los ingresos que lo llevan anotado, sin
 * recorte de fecha. Lo pide "Consultar código" del mesón, que atiende al
 * cliente que llega diciendo "me llegó un descuento" y necesita saber si
 * sigue disponible o cuándo y con qué patente se usó.
 *
 * Es una consulta por código y no un filtro en memoria justamente porque el
 * mesón corre en celulares con señal mala: traerle el historial completo para
 * buscar dos filas era el peor intercambio de toda la app.
 */
export async function usosDeCodigo(codigo: string): Promise<Pick<AppData, "ventas" | "ingresos">> {
  const db = getDb();
  const [ventasRows, ingresosRows] = await Promise.all([
    safe(db.select().from(ventas).where(eq(ventas.cuponCodigo, codigo)).orderBy(desc(ventas.fecha))),
    safe(db.select().from(ingresos).where(eq(ingresos.cuponCodigo, codigo)).orderBy(desc(ingresos.fecha))),
  ]);
  return sinClavesVacias({ ventas: ventasRows.map(ventaFromRow), ingresos: ingresosRows.map(ingresoFromRow) });
}

/**
 * Todo AppData de una sola vez, con `clientes.visitas/ultimaVisita` ya
 * corregidos (ver recalcularVisitasClientes). AppContext ya no la usa (carga
 * loadCore()/loadHistorial() por separado, ver ese archivo) — queda para
 * algún caller server-to-server que sí necesite el snapshot completo de una.
 */
export async function loadAll(): Promise<AppData> {
  // loadHistorialRango(null) y no loadHistorial(): acá sí se promete el
  // snapshot completo, y loadHistorial() recorta a DIAS_HISTORIAL_INICIAL.
  const [core, historial] = await Promise.all([loadCore(), loadHistorialRango(null)]);
  return {
    ...core,
    ...historial,
    clientes: recalcularVisitasClientes(core.clientes, historial.ingresos),
  };
}
