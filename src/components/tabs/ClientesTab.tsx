"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useState, type CSSProperties } from "react";
import { useApp } from "@/context/AppContext";
import { useEsEscritorio } from "@/hooks/useEsEscritorio";
import { TRAMO_LISTA, useListaPorTramos } from "@/hooks/useListaPorTramos";
import { normPlate } from "@/lib/helpers";
import { NIVELES, nivelesPorFicha } from "@/lib/helpers/niveles";
import { listarSuscripcionesOneclick, motivoNoBorrarCliente } from "@/lib/serverActions";
import type { Cliente } from "@/types";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ClientesMobileList } from "./clientes/ClientesMobileList";
import { ClientesTable } from "./clientes/ClientesTable";
import { filtrarYOrdenarClientes } from "./clientes/filtrarOrdenarClientes";

// Los mapas value → etiqueta son también los `items` del Select: sin ellos,
// Base UI no sabe resolver la etiqueta del valor seleccionado y el trigger
// muestra el value crudo (se veía "todos" en vez de "Web y Local").
const ESTADOS: Record<string, string> = {
  todos: "Todos los estados",
  Vigente: "Vigente",
  "Por vencer": "Por vencer",
  Vencido: "Vencido",
  "Sin plan": "Sin plan",
};

const ORIGENES: Record<string, string> = {
  todos: "Todos los orígenes",
  WEB: "Solo Web",
  LOCAL: "Solo Local",
  META_WHATSAPP: "Solo Meta / WhatsApp",
};

// Los values son las etiquetas que muestra la columna "Suscripción"
// (estadoRenovacion, ver @/lib/helpers/oneclick); "Sin RA" agrupa
// "Web sin RA" y "Local sin RA".
const SUSCRIPCIONES: Record<string, string> = {
  todas: "Todas las suscripciones",
  "Renovación automática": "Renovación automática",
  "RA WOO": "RA WOO",
  "Cancelada desde admin": "Cancelada desde admin",
  Cancelada: "Cancelada",
  "Sin RA": "Sin RA",
};

// Categoría del programa de rewards (ver @/lib/helpers/niveles). Los values son
// los ids internos: "platino" es VIP.
const CATEGORIAS: Record<string, string> = {
  todas: "Todas las categorías",
  ...Object.fromEntries(NIVELES.map((n) => [n.id, n.nombre])),
};

// .toolbar input es flex:1 con min-width 180px (globals.css) — los dos campos
// del rango de pasadas tienen que salirse de esa regla para no comerse la
// fila entera, y un className de Tailwind no le gana en especificidad.
const CAMPO_PASADAS: CSSProperties = { flex: "0 0 auto", minWidth: 0, width: 92, textAlign: "center" };

export default function ClientesTab() {
  const { data, ui, patchUi, commit, loadingHistorial } = useApp();
  const filtroEstado = ui.clientesFiltroEstado || "todos";
  const filtroOrigen = ui.clientesFiltroOrigen || "todos";
  const filtroSuscripcion = ui.clientesFiltroSuscripcion || "todas";
  const filtroPlan = ui.clientesFiltroPlan || "todos";
  const pasadasDesde = ui.clientesPasadasDesde || "";
  const pasadasHasta = ui.clientesPasadasHasta || "";
  const filtroCategoria = ui.clientesFiltroCategoria || "todas";
  const orden = ui.clientesOrden || "estado";
  const search = ui.search || "";

  // Las suscripciones Oneclick no viven en AppData/commit() (mismo criterio que
  // SuscripcionesTab y Correos Únicos): se piden una vez al montar y se indexan
  // por patente para la columna "Suscripción". Se queda con la PRIMERA fila de
  // cada patente porque el listado ya viene ordenado por estado (activa <
  // suspendida < pendiente < cancelada) — quien canceló y volvió a inscribir
  // tiene más de una fila, y la que manda es la viva.
  const [suscripciones, setSuscripciones] = useState<Map<string, string> | null>(null);
  useEffect(() => {
    let cancelado = false;
    listarSuscripcionesOneclick().then((filas) => {
      if (cancelado) return;
      const porPatente = new Map<string, string>();
      for (const s of filas) {
        const key = normPlate(s.patente);
        if (!porPatente.has(key)) porPatente.set(key, s.estado);
      }
      setSuscripciones(porPatente);
    });
    return () => {
      cancelado = true;
    };
  }, []);

  // Sin memo, esto recorría y ordenaba los 2000+ clientes desde cero en cada
  // tecla del buscador (y en cualquier otro render de este tab por una razón
  // ajena a la búsqueda) — con miles de filas es el costo dominante de cada
  // tecla tipeada. Con el valor diferido, el input muestra la tecla al tiro y
  // el filtro corre después, interrumpible si llega otra tecla.
  const searchDiferido = useDeferredValue(search);
  // La categoría sale de las pasadas (data.ingresos, que llega en la oleada
  // "historial"): se calcula una vez para toda la base, no por fila, y sirve a
  // la columna y al filtro. Mientras carga, el filtro no muestra a nadie.
  const filtroCategoriaCargando = filtroCategoria !== "todas" && loadingHistorial;
  const niveles = useMemo(
    () => (loadingHistorial ? null : nivelesPorFicha(data.clientes, data.ingresos)),
    [loadingHistorial, data.clientes, data.ingresos]
  );
  const filtradosSinCategoria = useMemo(
    () =>
      filtrarYOrdenarClientes(data.clientes, {
        search: searchDiferido,
        filtroEstado,
        filtroOrigen,
        filtroSuscripcion,
        filtroPlan,
        suscripciones,
        pasadasDesde,
        pasadasHasta,
        orden,
      }),
    [data.clientes, searchDiferido, filtroEstado, filtroOrigen, filtroSuscripcion, filtroPlan, suscripciones, pasadasDesde, pasadasHasta, orden]
  );
  const filtered = useMemo(() => {
    if (filtroCategoriaCargando) return [];
    return niveles && filtroCategoria !== "todas" ? filtradosSinCategoria.filter((c) => niveles.get(c.id) === filtroCategoria) : filtradosSinCategoria;
  }, [filtradosSinCategoria, niveles, filtroCategoria, filtroCategoriaCargando]);
  const esEscritorio = useEsEscritorio();
  const { visibles, restantes, mostrarMas } = useListaPorTramos(filtered);

  // Un value por plan presente en la base; "-" agrupa a los sin plan (mismo
  // fallback que muestra la columna).
  const PLANES = useMemo(() => {
    const items: Record<string, string> = { todos: "Todos los planes" };
    for (const p of [...new Set(data.clientes.map((c) => c.plan || "-"))].sort()) {
      items[p] = p === "-" ? "Sin plan asignado" : p;
    }
    return items;
  }, [data.clientes]);

  const total = data.clientes.length;
  const hayFiltro =
    Boolean(search) ||
    filtroEstado !== "todos" ||
    filtroOrigen !== "todos" ||
    filtroSuscripcion !== "todas" ||
    filtroPlan !== "todos" ||
    filtroCategoria !== "todas" ||
    Boolean(pasadasDesde) ||
    Boolean(pasadasHasta);

  const sortHeader = (campo: "vencimiento" | "visitas") => {
    const asc = `${campo}_asc`;
    const desc = `${campo}_desc`;
    patchUi({ clientesOrden: orden === asc ? desc : asc });
  };

  const flecha = (campo: "vencimiento" | "visitas") => {
    if (orden === `${campo}_asc`) return " ▲";
    if (orden === `${campo}_desc`) return " ▼";
    return "";
  };

  // useCallback acá no es cosmético: son props de ClienteRow (memoizado, ver
  // ./clientes/ClienteRow) — si llegaran con una referencia nueva en cada
  // render (como antes), el memo de cada fila sería un no-op.
  const abrirInfo = useCallback((c: Cliente) => patchUi({ modal: { type: "clienteInfo", data: c } }), [patchUi]);
  const abrirEditar = useCallback((c: Cliente) => patchUi({ modal: { type: "client", data: c } }), [patchUi]);

  const eliminar = useCallback(
    async (c: Cliente) => {
      const motivo = await motivoNoBorrarCliente(c.id).catch(() => "No se pudo revisar la ficha. Intenta de nuevo.");
      if (motivo) {
        patchUi({
          modal: { type: "confirm", mensaje: `No se puede eliminar a ${c.nombre} (${c.patente || "sin auto"}).\n\n${motivo}`, confirmLabel: "Entendido", danger: false, onConfirm: () => {} },
        });
        return;
      }
      patchUi({
        modal: {
          type: "confirm",
          mensaje: `¿Eliminar a ${c.nombre} (${c.patente || "sin auto"})? Esta acción no se puede deshacer.`,
          onConfirm: () => {
            commit({ clientes: data.clientes.filter((x) => x.id !== c.id) });
          },
        },
      });
    },
    [data.clientes, patchUi, commit]
  );

  return (
    <div>
      <div className="toolbar">
        <input
          placeholder="Buscar por nombre, patente o celular..."
          value={ui.search || ""}
          onChange={(e) => patchUi({ search: e.target.value })}
        />
        <Select items={ESTADOS} value={filtroEstado} onValueChange={(v) => v && patchUi({ clientesFiltroEstado: v })}>
          <SelectTrigger className="w-full max-w-[170px]">
            <SelectValue className="justify-center text-center" />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(ESTADOS).map(([valor, etiqueta]) => (
              <SelectItem key={valor} value={valor}>
                {etiqueta}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select items={ORIGENES} value={filtroOrigen} onValueChange={(v) => v && patchUi({ clientesFiltroOrigen: v })}>
          <SelectTrigger className="w-full max-w-[150px]">
            <SelectValue className="justify-center text-center" />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(ORIGENES).map(([valor, etiqueta]) => (
              <SelectItem key={valor} value={valor}>
                {etiqueta}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select items={PLANES} value={filtroPlan} onValueChange={(v) => v && patchUi({ clientesFiltroPlan: v })}>
          <SelectTrigger className="w-full max-w-[170px]">
            <SelectValue className="justify-center text-center" />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(PLANES).map(([valor, etiqueta]) => (
              <SelectItem key={valor} value={valor}>
                {etiqueta}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select items={SUSCRIPCIONES} value={filtroSuscripcion} onValueChange={(v) => v && patchUi({ clientesFiltroSuscripcion: v })}>
          <SelectTrigger className="w-full max-w-[200px]">
            <SelectValue className="justify-center text-center" />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(SUSCRIPCIONES).map(([valor, etiqueta]) => (
              <SelectItem key={valor} value={valor}>
                {etiqueta}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select items={CATEGORIAS} value={filtroCategoria} onValueChange={(v) => v && patchUi({ clientesFiltroCategoria: v })}>
          <SelectTrigger className="w-full max-w-[180px]">
            <SelectValue className="justify-center text-center" />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(CATEGORIAS).map(([valor, etiqueta]) => (
              <SelectItem key={valor} value={valor}>
                {etiqueta}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-muted-foreground">Pasadas</span>
          <input
            type="number"
            min={0}
            style={CAMPO_PASADAS}
            placeholder="desde"
            value={pasadasDesde}
            onChange={(e) => patchUi({ clientesPasadasDesde: e.target.value })}
          />
          <input
            type="number"
            min={0}
            style={CAMPO_PASADAS}
            placeholder="hasta"
            value={pasadasHasta}
            onChange={(e) => patchUi({ clientesPasadasHasta: e.target.value })}
          />
        </div>
        <button className="btn" onClick={() => patchUi({ modal: { type: "client", data: null } })}>
          + Nuevo cliente
        </button>
      </div>

      <div className="mb-3 text-xs text-muted-foreground">
        {filtroCategoriaCargando
          ? "Cargando los lavados para calcular la categoría…"
          : hayFiltro
          ? `${filtered.length.toLocaleString("es-CL")} de ${total.toLocaleString("es-CL")} ${total === 1 ? "cliente" : "clientes"}`
          : `${total.toLocaleString("es-CL")} ${total === 1 ? "cliente" : "clientes"}`}
      </div>

      {esEscritorio ? (
        <ClientesTable clientes={visibles} suscripciones={suscripciones} niveles={niveles} onSortHeader={sortHeader} flecha={flecha} onInfo={abrirInfo} onEditar={abrirEditar} onEliminar={eliminar} />
      ) : (
        <ClientesMobileList clientes={visibles} suscripciones={suscripciones} niveles={niveles} onInfo={abrirInfo} onEditar={abrirEditar} onEliminar={eliminar} />
      )}
      {restantes > 0 && (
        <button className="btn ghost" style={{ marginTop: 12 }} onClick={mostrarMas}>
          Mostrar {Math.min(restantes, TRAMO_LISTA)} más (quedan {restantes.toLocaleString("es-CL")})
        </button>
      )}
    </div>
  );
}
