"use client";

import { useMemo, useState } from "react";
import { consultarCodigo } from "@/lib/serverActions";
import { fmtCaducidad, fmtCLP, fmtFecha, fmtHora } from "@/lib/helpers";
import { desgloseVenta, indexarCuponesPorCodigo } from "@/lib/helpers/desgloseVenta";
import type { Cupon, Ingreso, Venta } from "@/types";

type Consulta = { codigo: string; cupon: Cupon | null; ventas: Venta[]; ingresos: Ingreso[] };

// Consulta de un código de descuento/ticket para el cliente que llega diciendo
// "me llegó un descuento": dice si sigue disponible, o cuándo (día y hora), con
// qué patente y quién lo usó. No registra nada.
//
// Pregunta a la base por ese código en vez de filtrar lo que el mesón tiene
// cargado: el código puede ser viejo (y loadCore ya solo trae los vivos) y sus
// usos pueden estar fuera de la ventana de historial del login. Son dos filas,
// y el mesón corre con señal mala — traer el historial completo para
// encontrarlas era el peor intercambio posible.
export default function ConsultaCodigo() {
  const [texto, setTexto] = useState("");
  const [consulta, setConsulta] = useState<Consulta | null>(null);
  const [consultando, setConsultando] = useState(false);
  const [err, setErr] = useState("");

  const codigo = consulta?.codigo ?? "";
  const cupon = consulta?.cupon ?? undefined;
  const cuponesPorCodigo = useMemo(() => indexarCuponesPorCodigo(cupon ? [cupon] : []), [cupon]);

  // Usos registrados con ese código: las ventas dicen cuánto pagó; los
  // ingresos cubren los vales/tickets, que no generan venta.
  const usos = useMemo(() => {
    if (!consulta) return [];
    const ventas = consulta.ventas.map((v) => ({ fecha: v.fecha, patente: v.patente, operador: v.creadoPor, venta: v }));
    const ingresos = consulta.ingresos
      // El ingreso que acompaña a una venta ya está contado por la venta.
      .filter((i) => !ventas.some((v) => v.patente === i.patente && Math.abs(new Date(v.fecha).getTime() - new Date(i.fecha).getTime()) < 60_000))
      .map((i) => ({ fecha: i.fecha, patente: i.patente, operador: i.creadoPor, venta: undefined }));
    return [...ventas, ...ingresos].sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
  }, [consulta]);

  const vencido = cupon ? new Date(cupon.fechaCaducidad).getTime() < Date.now() : false;
  // Si el cupón dice usado pero no hay venta ni ingreso con el código (ej. se
  // aplicó solo por patente), se muestra el uso que guardó el propio cupón.
  const usoDelCupon =
    cupon?.usado && cupon.fechaUso && usos.length === 0
      ? [{ fecha: cupon.fechaUso, patente: cupon.patenteUso || "-", operador: cupon.operadorUso, venta: undefined }]
      : [];
  const listaUsos = [...usos, ...usoDelCupon];

  const consultar = async () => {
    const buscado = texto.trim().toUpperCase();
    if (!buscado) return;
    setConsultando(true);
    setErr("");
    try {
      const r = await consultarCodigo(buscado);
      setConsulta({ codigo: buscado, ...r });
    } catch {
      setConsulta(null);
      setErr("No se pudo consultar el código (sin conexión). Intenta de nuevo.");
    } finally {
      setConsultando(false);
    }
  };

  return (
    <div className="scan-panel" style={{ marginTop: 20 }}>
      <h2>Consultar código</h2>
      <div className="hint">Escribe el código que el cliente tiene en su mensaje para ver si está disponible o cuándo se usó</div>
      <input
        className="plate-input"
        style={{ fontSize: 16 }}
        placeholder="Ej: QMQFH9"
        maxLength={12}
        value={texto}
        onChange={(e) => setTexto(e.target.value.toUpperCase())}
        onKeyDown={(e) => {
          if (e.key === "Enter") consultar();
        }}
      />
      <br />
      <button className="btn ghost" style={{ marginTop: 10 }} onClick={consultar} disabled={!texto.trim() || consultando}>
        {consultando ? "Consultando…" : "Consultar"}
      </button>

      {err && <div className="err" style={{ marginTop: 12 }}>{err}</div>}
      {!consultando && codigo && !cupon && <div className="err" style={{ marginTop: 12 }}>No existe ningún código {codigo}.</div>}

      {cupon && (
        <div className="quick-form" style={{ maxWidth: 420, margin: "14px auto 0", textAlign: "left" }}>
          <div>
            <strong>{cupon.codigo}</strong> · {cupon.nombreLote}
          </div>
          <div>
            {cupon.tipo === "vale"
              ? "Lavado de regalo (ticket)"
              : cupon.esPorcentaje
                ? `${cupon.valor}% de descuento`
                : `${fmtCLP(cupon.valor)} de descuento`}
            {cupon.patenteAsignada ? ` · solo para la patente ${cupon.patenteAsignada}` : " · sirve para cualquier patente"}
          </div>
          <div>Válido hasta el {fmtCaducidad(cupon.fechaCaducidad)} (incluido)</div>
          <div style={{ marginTop: 6, fontWeight: 600 }}>
            {cupon.usado || listaUsos.length > 0 ? (
              <span style={{ color: "var(--red, #e5484d)" }}>Ya fue usado</span>
            ) : vencido ? (
              <span style={{ color: "var(--red, #e5484d)" }}>Vencido sin usar</span>
            ) : (
              <span style={{ color: "var(--green)" }}>Disponible</span>
            )}
          </div>
          {listaUsos.map((u, n) => {
            const d = u.venta ? desgloseVenta(u.venta, cuponesPorCodigo) : null;
            return (
              <div key={n} style={{ borderTop: "1px solid var(--border, #333)", paddingTop: 6 }}>
                Usado el {fmtFecha(u.fecha)} a las {fmtHora(u.fecha)} · patente <strong>{u.patente}</strong>
                {u.operador ? ` · atendió ${u.operador}` : ""}
                {u.venta && d && (
                  <div>
                    {u.venta.tipo}: {fmtCLP(d.precioLista)}
                    {d.descuento > 0 ? ` − ${fmtCLP(d.descuento)}` : ""} = pagó <strong>{fmtCLP(d.total)}</strong>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
