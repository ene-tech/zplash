"use client";

import { useMemo, useState } from "react";
import { useAppData } from "@/context/AppContext";
import { avisoPagoWeb, ESTADOS_CITA, esEstadoFinal, esRetrocesoInvalido, notasDeHoraPagada, ventasPorCita } from "@/lib/agenda";
import { fmtTelefono, sumarDias, todayYMD } from "@/lib/helpers";
import type { Cita, Venta } from "@/types";
import Desplegable from "@/components/ui/desplegable";

/** Etiqueta de una hora pagada en la web. Va con las notas porque ahí está el
 * auto y el tamaño que declaró el cliente, que es lo que definió el precio. */
function PagoWeb({ cita, ventas }: { cita: Cita; ventas?: Venta[] }) {
  const aviso = avisoPagoWeb(cita.estado, ventas);
  if (!aviso) return null;
  return (
    <div style={{ marginTop: 4, color: "var(--gray)", fontSize: 12 }}>
      <span className={`status-pill ${aviso.cls}`} style={{ display: "inline-block", marginBottom: 4, borderRadius: 12 }}>
        {aviso.texto}
      </span>
      <div>{notasDeHoraPagada(cita.notas)}</div>
    </div>
  );
}

// Vista de día (igual estructura que la Agenda de ConsultaPro: navegar
// día a día en vez de un calendario semanal completo). Cada cita lista los
// servicios ligados vía cita_servicios (equivalente a cita_procedimientos),
// no un nombre único.
export function CitasDelDia() {
  const { data, commit } = useAppData();
  const [fecha, setFecha] = useState(todayYMD());

  const nombresServicios = (ids: string[]) => {
    const nombres = ids.map((id) => data.servicios.find((s) => s.id === id)?.nombre).filter(Boolean);
    return nombres.length ? nombres.join(", ") : "—";
  };

  const citasDelDia = data.citas
    .filter((c) => c.fechaHora.slice(0, 10) === fecha)
    .sort((a, b) => new Date(a.fechaHora).getTime() - new Date(b.fechaHora).getTime());

  const ventasDe = useMemo(() => ventasPorCita(data.ventas), [data.ventas]);

  const cambiarEstado = (cita: Cita, estado: Cita["estado"]) => {
    commit({ citas: data.citas.map((c) => (c.id === cita.id ? { ...c, estado } : c)) });
  };

  return (
    <div className="modal" style={{ maxWidth: 780, margin: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
        <button className="btn ghost" style={{ marginTop: 0 }} onClick={() => setFecha(sumarDias(fecha, -1))}>
          ← Día anterior
        </button>
        <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} style={{ flex: "0 0 auto" }} />
        <button className="btn ghost" style={{ marginTop: 0 }} onClick={() => setFecha(sumarDias(fecha, 1))}>
          Día siguiente →
        </button>
      </div>

      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Hora</th>
              <th>Servicios</th>
              <th>Cliente</th>
              <th>Contacto</th>
              <th>Origen</th>
              <th>Estado</th>
            </tr>
          </thead>
          <tbody>
            {citasDelDia.length === 0 ? (
              <tr>
                <td colSpan={6}>
                  <div className="empty">Sin citas agendadas ese día</div>
                </td>
              </tr>
            ) : (
              citasDelDia.map((c) => (
                <tr key={c.id}>
                  <td>{new Date(c.fechaHora).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" })}</td>
                  <td>{nombresServicios(c.servicioIds)}</td>
                  <td>
                    {c.nombre} <span className="plate-tag">{c.patente}</span>
                    <PagoWeb cita={c} ventas={ventasDe.get(c.id)} />
                  </td>
                  <td>{c.telefono ? fmtTelefono(c.telefono) : "-"}</td>
                  <td>
                    <span className={`status-pill ${c.origen === "publico" ? "warn" : "ok"}`}>
                      {c.origen === "publico" ? "Público" : "Interno"}
                    </span>
                  </td>
                  <td>
                    <Desplegable
                      value={c.estado}
                      onChange={(e) => cambiarEstado(c, e.target.value as Cita["estado"])}
                      disabled={esEstadoFinal(c.estado)}
                    >
                      {ESTADOS_CITA.map((e) => (
                        <option key={e.valor} value={e.valor} disabled={esRetrocesoInvalido(c.estado, e.valor)}>
                          {e.label}
                        </option>
                      ))}
                    </Desplegable>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
