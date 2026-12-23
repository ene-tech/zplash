"use client";

import { useMemo, useState } from "react";
import { useAppData } from "@/context/AppContext";
import { autoYTamanoDeNota, avisoPagoWeb, ESTADOS_CITA, ventasPorCita } from "@/lib/agenda";
import { calzaBusqueda } from "@/lib/helpers/buscarEnLista";
import { fmtTelefono } from "@/lib/helpers/validadores";
import { useListaPorTramos } from "@/hooks/useListaPorTramos";
import { TAMANO_LABEL, type Cita } from "@/types";

// Resumen de la Agenda: todas las citas inscritas (web y mesón) en una sola
// lista, con el detalle de lo que hay que hacer y la fecha. Solo lectura: el
// estado se cambia en "Citas del día".

type Filtro = "proximas" | "anteriores" | "todas";

const LABEL_ESTADO = new Map(ESTADOS_CITA.map((e) => [e.valor, e.label]));

const CLASE_ESTADO: Record<Cita["estado"], "ok" | "warn" | "bad"> = {
  agendado: "warn",
  recibido: "ok",
  en_limpieza: "ok",
  listo_entrega: "ok",
  retirado: "ok",
  cancelada: "bad",
  no_asistio: "bad",
};

const fechaDe = (d: Date) => {
  const dia = d.toLocaleDateString("es-CL", { weekday: "short" }).replace(".", "");
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dia} ${dd}-${mm}-${d.getFullYear()}`;
};
const horaDe = (d: Date) => d.toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export function ResumenCitas() {
  const { data } = useAppData();
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [busqueda, setBusqueda] = useState("");
  // Hora de corte fija al abrir la pestaña: basta para separar próximas de anteriores.
  const [ahora] = useState(() => Date.now());

  const nombreServicio = useMemo(() => new Map(data.servicios.map((s) => [s.id, s.nombre])), [data.servicios]);
  const ventasDe = useMemo(() => ventasPorCita(data.ventas), [data.ventas]);

  // Próximas primero (la más cercana arriba), después las anteriores (la más
  // reciente arriba). "Próxima" = la hora todavía no termina.
  const { proximas, anteriores } = useMemo(() => {
    const prox: Cita[] = [];
    const ant: Cita[] = [];
    for (const c of data.citas) {
      const fin = new Date(c.fechaHora).getTime() + c.duracionMinutos * 60_000;
      (fin >= ahora ? prox : ant).push(c);
    }
    const t = (c: Cita) => new Date(c.fechaHora).getTime();
    prox.sort((a, b) => t(a) - t(b));
    ant.sort((a, b) => t(b) - t(a));
    return { proximas: prox, anteriores: ant };
  }, [data.citas, ahora]);

  const lista = useMemo(() => {
    const base = filtro === "proximas" ? proximas : filtro === "anteriores" ? anteriores : [...proximas, ...anteriores];
    const q = busqueda.trim();
    if (!q) return base;
    return base.filter((c) =>
      calzaBusqueda(
        [c.patente, c.nombre, c.telefono ?? "", ...c.servicioIds.map((id) => nombreServicio.get(id) ?? id)].join(" "),
        q,
      ),
    );
  }, [filtro, proximas, anteriores, busqueda, nombreServicio]);

  const { visibles, restantes, mostrarMas } = useListaPorTramos(lista);

  const boton = (valor: Filtro, texto: string, n: number) => (
    <button className={`btn ${filtro === valor ? "" : "ghost"}`} style={{ marginTop: 0 }} onClick={() => setFiltro(valor)}>
      {texto} ({n})
    </button>
  );

  return (
    <div className="modal" style={{ maxWidth: 1000, margin: 0 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 16 }}>
        {boton("todas", "Todas", proximas.length + anteriores.length)}
        {boton("proximas", "Próximas", proximas.length)}
        {boton("anteriores", "Anteriores", anteriores.length)}
        <input
          placeholder="Buscar por patente, nombre, celular o servicio..."
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          style={{ flex: "1 1 220px" }}
        />
      </div>

      {/* Ancho mínimo: en el celular la tabla se desliza de lado en vez de
          partir el nombre del servicio palabra por palabra. */}
      <div className="table-scroll">
        <table style={{ minWidth: 820 }}>
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Servicio a realizar</th>
              <th>Cliente</th>
              <th>Contacto</th>
              <th>Origen</th>
              <th>Estado</th>
            </tr>
          </thead>
          <tbody>
            {visibles.length === 0 ? (
              <tr>
                <td colSpan={6}>
                  <div className="empty">Sin citas</div>
                </td>
              </tr>
            ) : (
              visibles.map((c) => {
                const inicio = new Date(c.fechaHora);
                const fin = new Date(inicio.getTime() + c.duracionMinutos * 60_000);
                const { auto, tamano } = autoYTamanoDeNota(c.notas);
                const pago = avisoPagoWeb(c.estado, ventasDe.get(c.id));
                const servicios = c.servicioIds.map((id) => nombreServicio.get(id) ?? id);
                return (
                  <tr key={c.id}>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <div style={{ fontWeight: 600 }}>{fechaDe(inicio)}</div>
                      <div style={{ color: "var(--gray)", fontSize: 12 }}>
                        {horaDe(inicio)} – {horaDe(fin)}
                      </div>
                    </td>
                    <td>
                      {servicios.length ? (
                        <>
                          <div>{servicios[0]}</div>
                          {servicios.slice(1).map((s) => (
                            <div key={s} style={{ fontSize: 13 }}>+ {s}</div>
                          ))}
                        </>
                      ) : (
                        "—"
                      )}
                      {(auto || tamano) && (
                        <div style={{ color: "var(--gray)", fontSize: 12, marginTop: 2 }}>
                          {[auto, tamano ? `tamaño ${TAMANO_LABEL[tamano]}` : ""].filter(Boolean).join(" · ")}
                        </div>
                      )}
                      {pago && (
                        <span className={`status-pill ${pago.cls}`} style={{ display: "inline-block", marginTop: 4, borderRadius: 12 }}>
                          {pago.texto}
                        </span>
                      )}
                    </td>
                    <td>
                      {c.nombre} <span className="plate-tag">{c.patente}</span>
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>{c.telefono ? fmtTelefono(c.telefono) : "-"}</td>
                    <td>
                      <span className={`status-pill ${c.origen === "publico" ? "warn" : "ok"}`}>
                        {c.origen === "publico" ? "Web" : "Local"}
                      </span>
                    </td>
                    <td>
                      <span className={`status-pill ${CLASE_ESTADO[c.estado]}`}>{LABEL_ESTADO.get(c.estado) ?? c.estado}</span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {restantes > 0 && (
        <button className="btn ghost" onClick={mostrarMas}>
          Mostrar más ({restantes})
        </button>
      )}
    </div>
  );
}
