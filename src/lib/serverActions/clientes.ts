"use server";

import { after } from "next/server";
import * as dataAccess from "@/lib/dataAccess";
import {
  esExentoFormatoCliente,
  isValidPatente,
  isValidRut,
  normPlate,
  puedeCorregirContacto,
  rechazoClienteSinPatente,
  resolverPatentePendiente,
  type FallasContacto,
} from "@/lib/helpers";
import { sesionActual, tieneModulo } from "@/lib/session";
import { evaluarReglasPorCambioPatente } from "@/lib/whatsapp/reglas";
import type { Cliente, ClientePatch } from "@/types";

// Campos que registrarIngreso() (@/lib/logic) toca como efecto colateral de
// dar ingreso a un vehículo en el módulo Operador: cualquier sesión válida
// puede provocar este patch aunque no tenga el módulo "clientes" (ver
// esCambioPermitidoSinModuloClientes más abajo). El resto de los campos solo
// puede cambiarlos una sesión con "clientes" (ClientModal/BulkModal).
// patentePendiente/patentePendienteDesde también van acá aunque no las toque
// registrarIngreso(): son un campo administrado por el sistema (ver
// resolverPatentePendiente), no algo que un operador renovando un plan
// (CAMPOS_VENTA_PLAN_SIN_MODULO_CLIENTES) esté pidiendo cambiar — sin esto,
// si su copia local del cliente queda desactualizada respecto a una
// solicitud de cambio de patente guardada recién por un admin, la
// comparación `row[campo] === anterior[campo]` de abajo las ve distintas y
// bloquea sin motivo una renovación legítima.
const CAMPOS_ACTUALIZABLES_SIN_MODULO_CLIENTES = new Set<keyof Cliente>([
  "visitas",
  "ultimaVisita",
  "patentePendiente",
  "patentePendienteDesde",
]);

// Datos de contacto que cualquier operador corrige aunque ya tengan valor
// (botón "Editar" de OperadorFoundResult): el cliente los dicta en el mesón.
// Antes solo se podían completar vacíos, o corregir el dato fallado desde
// AvisoContactoCliente (Jeny/Administración/Gerencia). El vehículo, en
// cambio, solo se completa cuando llega vacío.
const CAMPOS_EDITABLES_OPERADOR = new Set<keyof Cliente>(["nombre", "telefono", "email"]);

// Datos de factura que el operador elige o tipea al cobrar (PagoModal, p. ej.
// el upgrade de un cliente que ya pasó). Solo sobre una ficha que no factura
// (sin RUT, o con Boleta aunque le haya quedado un RUT) y con un RUT válido:
// nunca cambia la empresa a la que ya se le factura a ese cliente (eso sigue
// siendo del módulo "clientes").
const CAMPOS_FACTURA_FICHA_SIN_RUT = new Set<keyof Cliente>(["tipoDocumento", "rut", "razonSocial", "giro", "direccion"]);
const completaFacturaDeFichaSinRut = (patch: ClientePatch, anterior: Cliente) =>
  // El patch trae solo lo que cambió (patchDeCliente): una ficha que ya decía
  // Factura no manda tipoDocumento de nuevo.
  (!anterior.rut || anterior.tipoDocumento !== "Factura") &&
  (patch.tipoDocumento ?? anterior.tipoDocumento) === "Factura" &&
  isValidRut(patch.rut ?? anterior.rut ?? "") &&
  !!(patch.razonSocial ?? anterior.razonSocial)?.trim();

// Campos que renovar/reactivar/renovarWeb/contratarPlan/upgradeAPlan (ver
// OperadorFoundResult) y renovarPlan (@/lib/logic) tocan sobre un cliente
// ya existente al vender/renovar/reactivar un plan desde el módulo Operador.
// Ningún perfil de operador tiene el módulo "clientes" por defecto (ver
// PERFILES_DEFAULT) — sin esta excepción, cualquier venta de plan quedaba
// bloqueada acá, y como commit() insertaba la Venta igual aunque este upsert
// fallara, el operador veía "sin conexión", reintentaba, y quedaban Ventas
// duplicadas cobradas sin que el plan del cliente llegara a activarse nunca.
// Ese segundo efecto ya no ocurre (commit() aborta el resto de la escritura
// si el cliente no se guardó, ver AppContext.commit), pero la excepción sigue
// siendo necesaria para que la venta de plan se pueda guardar de una.
// fechaContratacion: el ancla del ciclo se mueve a hoy cuando el ciclo no se
// ancla al vencimiento (ver renovarPlan en @/lib/logic/ingresos y
// cicloPlanDesde); sin ella acá, contratar/reactivar a un vencido caía en
// "sin conexión" para todo operador (7-sep-2026).
const CAMPOS_VENTA_PLAN_SIN_MODULO_CLIENTES = new Set<keyof Cliente>(["plan", "ilimitadoHasta", "vencimiento", "ultimaRenovacion", "fechaContratacion"]);

// Antes, upsertClientes exigía solo tieneSesionValida(): cualquier perfil
// logueado podía guardar un cliente. Al agregar el gate de tieneModulo
// ("clientes") para proteger la edición real de clientes (alta/edición desde
// ClientModal/BulkModal), este mismo Server Action también recibe, sin que el
// operador lo note, el patch incidental que registrarIngreso() hace sobre
// `visitas`/`ultimaVisita` en cada "Registrar ingreso" — y como los perfiles
// de operador no tienen el módulo "clientes" por defecto, ese patch quedaba
// bloqueado y el commit completo (ingreso incluido) se revertía. Por eso acá
// se compara cada fila contra lo que ya hay en la base: si el único cambio
// real es visitas/ultimaVisita, se permite sin el módulo "clientes".
//
// Además, dar de alta un vehículo *nuevo* desde el botón "+ Agregar vehículo
// nuevo" del módulo Operador (ClientModal con contexto="operador") tampoco
// pasaba este chequeo: al no existir todavía la fila en la base, no calzaba
// como "solo visitas" y quedaba bloqueado igual, mostrando "sin conexión" en
// vez de reflejar que era un tema de permisos — un operador sin el módulo
// "clientes" (el caso por defecto, ver PERFILES_DEFAULT) nunca podía registrar
// un cliente que llegaba por primera vez. Se exime también ese caso: una fila
// que no existe aún en la base es un alta, no una edición de datos ajenos, y
// cualquier sesión con el módulo "operador" ya puede hacer ese alta desde el
// punto de venta.
// Desde que upsertClientes recibe patches (solo los campos que la sesión
// realmente cambió, ver patchDeCliente en @/lib/helpers/clientes) en vez de
// la fila completa, "qué campos toca esta escritura" es simplemente
// Object.keys(patch) — ya no hace falta comparar valor por valor contra
// `anterior` para saberlo (un campo ausente del patch, por definición, no
// cambió).
function patchSoloContiene(patch: ClientePatch, permitidos: Set<keyof Cliente>): boolean {
  return (Object.keys(patch) as (keyof Cliente)[]).every((campo) => campo === "id" || permitidos.has(campo));
}

async function esCambioPermitidoSinModuloClientes(patches: ClientePatch[], porId: Map<string, Cliente>): Promise<boolean> {
  const soloVisitas = patches.every(
    (patch) => porId.has(patch.id) && patchSoloContiene(patch, CAMPOS_ACTUALIZABLES_SIN_MODULO_CLIENTES)
  );
  if (soloVisitas) return true;

  const todasAltasNuevas = patches.every((patch) => !porId.has(patch.id));
  if (todasAltasNuevas) {
    if (await tieneModulo("operador")) return true;
    // El POS de la tienda registra al comprador para engancharle la compra
    // (ver PosView), pero un alta desde ahí va SIN plan: el módulo "pos" no
    // pasa por el cobro del mesón, así que permitirle plan/vencimiento sería
    // regalar suscripciones sin venta que las respalde.
    if (await tieneModulo("pos")) return patches.every((patch) => !patch.plan && !patch.vencimiento);
    return false;
  }

  // Fila ya existente a la que el operador le corrige nombre/teléfono/correo
  // o le completa el vehículo vacío desde OperadorFoundResult, o los datos de
  // factura de una ficha sin RUT al cobrar (ver CAMPOS_FACTURA_FICHA_SIN_RUT).
  const soloFichaDelMeson = patches.every((patch) => {
    const anterior = porId.get(patch.id);
    if (!anterior) return false;
    const completaFactura = completaFacturaDeFichaSinRut(patch, anterior);
    return (Object.keys(patch) as (keyof Cliente)[]).every((campo) => {
      if (campo === "id" || CAMPOS_ACTUALIZABLES_SIN_MODULO_CLIENTES.has(campo)) return true;
      if (CAMPOS_EDITABLES_OPERADOR.has(campo)) return true;
      if (completaFactura && CAMPOS_FACTURA_FICHA_SIN_RUT.has(campo)) return true;
      return campo === "vehiculo" && !anterior.vehiculo;
    });
  });
  if (soloFichaDelMeson) return tieneModulo("operador");

  const soloVentaDePlan = patches.every(
    (patch) =>
      porId.has(patch.id) &&
      patchSoloContiene(patch, new Set([...CAMPOS_ACTUALIZABLES_SIN_MODULO_CLIENTES, ...CAMPOS_VENTA_PLAN_SIN_MODULO_CLIENTES]))
  );
  return soloVentaDePlan && tieneModulo("operador");
}

/** Para el aviso del mesón (AvisoContactoCliente): null si el perfil no corrige contacto. */
export async function revisarContactoCliente(clienteId: string): Promise<FallasContacto | null> {
  const sesion = await sesionActual();
  if (!sesion || !puedeCorregirContacto(sesion.modulos, sesion.nombre)) return null;
  const [cliente] = await dataAccess.getClientesByIds([clienteId]);
  return cliente ? dataAccess.fallasContactoCliente(cliente) : null;
}

export async function upsertClientes(recibidos: ClientePatch[]): Promise<boolean> {
  const conModuloClientes = await tieneModulo("clientes");
  // El cambio de patente se pide por solicitarCambioPatente, que exige el
  // módulo "clientes". Sin él se descarta (no se rechaza: una copia vieja de la
  // ficha no puede trabar una renovación): si se guardara, la renovación
  // siguiente pasaría la ficha y su tarjeta a la patente que eligió el operador.
  const patches = conModuloClientes
    ? recibidos
    : recibidos.map((patch) => {
        const limpio = { ...patch };
        delete limpio.patentePendiente;
        delete limpio.patentePendienteDesde;
        return limpio;
      });
  const anteriores = await dataAccess.getClientesByIds(patches.map((p) => p.id));
  const porId = new Map(anteriores.map((c) => [c.id, c]));
  if (!conModuloClientes && !(await esCambioPermitidoSinModuloClientes(patches, porId))) return false;
  const sesion = await sesionActual();
  if (!sesion) return false;
  // La UI (ClientModal/BulkModal) ya exige nombre y patente válida antes de
  // llamar acá, pero como todo Server Action queda invocable por POST directo
  // (ver comentario al inicio de src/lib/serverActions/index.ts), este es el único lugar
  // que de verdad puede impedir que se guarde un cliente sin nombre o con una
  // patente vacía — son las dos columnas NOT NULL de "clientes" (ver
  // src/db/schema.ts). Un patch que no toca nombre/patente se valida contra
  // el valor ya guardado (`anterior`): esos ya pasaron esta misma validación
  // cuando se escribieron, así que solo hay algo nuevo que chequear cuando el
  // patch los incluye — igual que un alta nueva, donde `anterior` no existe y
  // el patch (la fila completa, ver patchDeCliente) los tiene que traer sí o
  // sí. El perfil "Gerencia" queda exento de la validación de *formato* de la
  // patente (ver esExentoFormatoCliente en @/lib/helpers), igual que en
  // ClientModal, pero nombre y patente no vacíos se exigen a todos porque
  // ninguna sesión puede saltarse un NOT NULL de la base.
  //
  // Excepción (oct-2026): la ficha SIN patente de un comprador de la tienda.
  // Solo como alta de quien tiene el POS o el módulo "clientes" (el túnel y el
  // operador siguen exigiendo patente), o como edición de una ficha que YA
  // no tenía — nunca quitándole la patente a un auto. Y siempre con teléfono
  // o correo y sin plan (ver rechazoClienteSinPatente).
  const exentoFormato = esExentoFormatoCliente(sesion.nombre);
  const puedeAltaSinPatente = (await tieneModulo("pos")) || (await tieneModulo("clientes"));
  if (
    patches.some((patch) => {
      const anterior = porId.get(patch.id);
      const nombre = patch.nombre ?? anterior?.nombre;
      const patente = patch.patente ?? anterior?.patente;
      if (!nombre?.trim()) return true;
      if (!patente?.trim()) {
        const permitido = anterior ? !anterior.patente : puedeAltaSinPatente;
        return !permitido || !!rechazoClienteSinPatente({ ...anterior, ...patch });
      }
      return !exentoFormato && !isValidPatente(patente);
    })
  )
    return false;

  // Resuelve un cambio de patente pendiente (ver solicitarCambioPatente más
  // abajo) DESPUÉS del chequeo de permisos de arriba: ese chequeo debe evaluar
  // lo que el caller pidió cambiar de verdad (p.ej. un operador renovando un
  // plan, sin el módulo "clientes"), no el efecto colateral automático del
  // sistema de reemplazar la patente cuando el plan renueva a un período
  // nuevo — igual que vencimiento/plan/ultimaRenovacion en
  // CAMPOS_VENTA_PLAN_SIN_MODULO_CLIENTES, este swap nunca debe bloquearse
  // por falta del módulo "clientes".
  const cambiosPatente: { cliente: ClientePatch; patenteAnterior: string }[] = [];
  const ocupadas = await dataAccess.patentesOcupadas(
    patches.flatMap((patch) => {
      const pendiente = patch.vencimiento ? porId.get(patch.id)?.patentePendiente : undefined;
      return pendiente ? [pendiente] : [];
    })
  );
  const parchesResueltos = patches.map((patch) => {
    const anterior = porId.get(patch.id);
    const ocupante = ocupadas.get(anterior?.patentePendiente ?? "");
    const ocupada = !!ocupante && ocupante !== patch.id;
    const { fila, patenteAnterior } = resolverPatentePendiente(anterior, patch, ocupada);
    if (patenteAnterior) cambiosPatente.push({ cliente: fila, patenteAnterior });
    return fila;
  });

  // Separa altas (la fila no existe todavía en la base, ver porId recién
  // leído) de ediciones: solo las primeras se insertan completas, las
  // segundas se escriben campo por campo (ver dataAccess.upsertClientes) para
  // no pisar en la base algo que esta sesión nunca supo que había cambiado.
  const nuevos: Cliente[] = [];
  const actualizaciones: { anterior: Cliente; patch: ClientePatch }[] = [];
  for (const patch of parchesResueltos) {
    const anterior = porId.get(patch.id);
    if (anterior) actualizaciones.push({ anterior, patch });
    else nuevos.push(patch as Cliente); // alta nueva: patchDeCliente ya garantiza la fila completa
  }

  const ok = await dataAccess.upsertClientes(nuevos, actualizaciones);
  // after() (no un .catch() suelto): mismo motivo que insertVentas/insertIngresos
  // (@/lib/dataAccess/ventas, ingresos) — que Vercel mantenga viva la función
  // hasta que termine el envío del WhatsApp de aviso.
  if (ok && cambiosPatente.length) {
    after(() =>
      Promise.all(
        cambiosPatente.map(({ cliente, patenteAnterior }) => {
          // evaluarReglasPorCambioPatente necesita la ficha completa (nombre,
          // plan, etc. para evaluar condiciones y armar el mensaje) — `cliente`
          // acá puede ser un patch parcial, así que se reconstruye mezclando
          // con `anterior` (recién leído de la base, ver arriba).
          const completo = { ...porId.get(cliente.id), ...cliente } as Cliente;
          return evaluarReglasPorCambioPatente(completo, patenteAnterior).catch((error) =>
            console.error("Error evaluando reglas de WhatsApp por cambio de patente", cliente.id, error)
          );
        })
      )
    );
  }
  return ok;
}

// Guarda la solicitud de cambio de patente (módulo Clientes, ver ClientModal):
// no se aplica de inmediato — recién se reemplaza `patente` cuando el plan
// vigente renueva a un período nuevo (ver resolverPatentePendiente en
// @/lib/helpers y su uso más arriba en upsertClientes, y en
// @/lib/pagos/aplicarPagoAprobado para renovaciones automáticas Oneclick).
export async function solicitarCambioPatente(clienteId: string, nuevaPatente: string): Promise<boolean> {
  if (!(await tieneModulo("clientes"))) return false;
  const sesion = await sesionActual();
  if (!sesion) return false;
  const patente = normPlate(nuevaPatente);
  if (!patente || (!esExentoFormatoCliente(sesion.nombre) && !isValidPatente(patente))) return false;

  const [actual] = await dataAccess.getClientesByIds([clienteId]);
  if (!actual) return false;
  if (normPlate(actual.patente) === patente) return false; // ya es la patente vigente, nada que solicitar

  const otro = await dataAccess.buscarClientePorPatente(patente);
  if (otro && otro.id !== clienteId) return false; // ya hay otro cliente con esa patente

  return dataAccess.actualizarPatentePendiente(clienteId, patente);
}

/**
 * El operador apretó, con el aviso de AvisoPasaAX5 a la vista, el botón que le
 * dice "Contratar Plan X5" para un cliente que venía del ilimitado viejo. Ese
 * click es la aceptación del cliente y se registra antes de cobrar: es lo que
 * destraba el cobro y lo que reactiva su renovación automática si el cron la
 * había pausado (ver requiereValidacionX5 y registrarAceptacionX5).
 *
 * Pide el módulo "operador" y no "clientes": esto se marca en el mesón
 * atendiendo, no desde la ficha del módulo de clientes.
 */
export async function aceptarPasoAX5(clienteId: string): Promise<boolean> {
  if (!(await tieneModulo("operador"))) return false;
  const sesion = await sesionActual();
  if (!sesion) return false;
  return dataAccess.registrarAceptacionX5(clienteId);
}

export async function cancelarCambioPatente(clienteId: string): Promise<boolean> {
  if (!(await tieneModulo("clientes"))) return false;
  return dataAccess.actualizarPatentePendiente(clienteId, null);
}

// Desde la ficha: pasa todo el historial de la patente vieja a esta y borra la
// ficha vieja (ver dataAccess.fusionarClientes).
export async function fusionarClientes(viejoId: string, nuevoId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(await tieneModulo("clientes"))) return { ok: false, error: "Sin permiso" };
  const sesion = await sesionActual();
  if (!sesion) return { ok: false, error: "Sin sesión" };
  return dataAccess.fusionarClientes(viejoId, nuevoId, sesion.nombre);
}

/** Lo pregunta la lista de clientes antes de confirmar el borrado. */
export async function motivoNoBorrarCliente(id: string): Promise<string | null> {
  if (!(await tieneModulo("clientes"))) return "Sin permiso para borrar fichas.";
  return dataAccess.motivoNoBorrarCliente(id);
}

export async function deleteClientes(ids: string[]): Promise<boolean> {
  if (!(await tieneModulo("clientes"))) return false;
  return dataAccess.deleteClientes(ids);
}
