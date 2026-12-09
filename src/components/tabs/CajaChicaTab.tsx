"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { useAppData } from "@/context/AppContext";
import {
  guardarCajaChica,
  listarCajasChicas,
  listarFacturasCompra,
} from "@/lib/serverActions";
import { esNotaCredito, nombreTipoDte } from "@/lib/dteCompra";
import { fmtCLP } from "@/lib/helpers";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import type { CajaChica, DocumentoCompra } from "@/types";

// Caja chica: fondo fijo en efectivo a cargo de una persona. Se crea acá y,
// en Facturas de compra, una factura se contabiliza "pagada con caja chica"
// eligiendo cuál. Gastado = esas facturas (cuyo egreso sigue pagado con caja
// chica); saldo = fondo − gastado.

const fechaCorta = (f: string) => f.split("-").reverse().join("-");

const nuevoId = () => "cch" + Date.now() + Math.floor(Math.random() * 1000);

type Form = { id: string | null; nombre: string; responsable: string; monto: string };
const FORM_VACIO: Form = { id: null, nombre: "", responsable: "", monto: "" };

export default function CajaChicaTab() {
  const { data } = useAppData();
  const [cajas, setCajas] = useState<CajaChica[] | null>(null);
  const [docs, setDocs] = useState<DocumentoCompra[]>([]);
  const [errorCarga, setErrorCarga] = useState(false);
  const [form, setForm] = useState<Form>(FORM_VACIO);
  const [msg, setMsg] = useState<{ texto: string; ok: boolean } | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [abierta, setAbierta] = useState<string | null>(null);

  useEffect(() => {
    let vigente = true;
    Promise.all([listarCajasChicas(), listarFacturasCompra()]).then(([c, d]) => {
      if (!vigente) return;
      setErrorCarga(!c);
      setCajas(c || []);
      setDocs(d || []);
    });
    return () => {
      vigente = false;
    };
  }, []);

  // Facturas cargadas a cada caja. Si después alguien cambió el estado del
  // egreso (p. ej. a "Pagado desde CC"), ya no cuenta contra la caja.
  const facturasPorCaja = useMemo(() => {
    const estadoEgreso = new Map(
      data.movimientosContables.map((m) => [m.id, m.estado]),
    );
    const out = new Map<string, DocumentoCompra[]>();
    for (const d of docs) {
      if (
        !d.cajaChicaId ||
        d.estado !== "contabilizado" ||
        d.clasificacion !== "gasto" ||
        !d.movimientoContableId ||
        estadoEgreso.get(d.movimientoContableId) !== "pagado_caja_chica"
      )
        continue;
      out.set(d.cajaChicaId, [...(out.get(d.cajaChicaId) || []), d]);
    }
    return out;
  }, [docs, data.movimientosContables]);

  const montoDoc = (d: DocumentoCompra) =>
    (esNotaCredito(d.tipoDte) ? -1 : 1) * d.montoTotal;
  const gastado = (c: CajaChica) =>
    (facturasPorCaja.get(c.id) || []).reduce((s, d) => s + montoDoc(d), 0);

  const guardar = async (caja: Pick<CajaChica, "id" | "nombre" | "responsable" | "montoFondo" | "activa">) => {
    setGuardando(true);
    try {
      const r = await guardarCajaChica(caja);
      if (!r.ok) {
        setMsg({ texto: r.error || "No se pudo guardar", ok: false });
        return false;
      }
      const lista = await listarCajasChicas();
      if (lista) setCajas(lista);
      return true;
    } finally {
      setGuardando(false);
    }
  };

  const enviarForm = async () => {
    const nombre = form.nombre.trim();
    const responsable = form.responsable.trim();
    const monto = Number(form.monto.replace(/\D/g, ""));
    if (!nombre) return setMsg({ texto: "Escribe el nombre de la caja", ok: false });
    if (!responsable) return setMsg({ texto: "Elige a quién se le asigna", ok: false });
    if (
      !form.id &&
      (cajas || []).some((c) => c.nombre.toLowerCase() === nombre.toLowerCase())
    )
      return setMsg({ texto: "Ya existe una caja con ese nombre", ok: false });
    const previa = (cajas || []).find((c) => c.id === form.id);
    const ok = await guardar({
      id: form.id || nuevoId(),
      nombre,
      responsable,
      montoFondo: monto,
      activa: previa ? previa.activa : true,
    });
    if (ok) {
      setMsg({ texto: form.id ? "Caja actualizada" : "Caja creada", ok: true });
      setForm(FORM_VACIO);
    }
  };

  const vacio =
    cajas === null
      ? "Cargando…"
      : errorCarga
        ? "No se pudieron cargar las cajas chicas"
        : "Todavía no hay cajas chicas";

  return (
    <div>
      <div className="modal" style={{ maxWidth: 520, margin: 0, marginBottom: 20 }}>
        <h3>{form.id ? "Editar caja chica" : "Nueva caja chica"}</h3>
        <div className="field">
          <label>Nombre</label>
          <input
            value={form.nombre}
            placeholder="Ej: Caja chica local"
            onChange={(e) => setForm({ ...form, nombre: e.target.value })}
          />
        </div>
        <div className="field">
          <label>Responsable</label>
          <input
            list="cajachica-responsables"
            value={form.responsable}
            placeholder="A quién se le asigna"
            onChange={(e) => setForm({ ...form, responsable: e.target.value })}
          />
          <datalist id="cajachica-responsables">
            {data.perfiles.map((p) => (
              <option key={p.id} value={p.nombre} />
            ))}
          </datalist>
        </div>
        <div className="field">
          <label>Monto del fondo</label>
          <input
            inputMode="numeric"
            value={form.monto}
            placeholder="Ej: 100000"
            onChange={(e) => setForm({ ...form, monto: e.target.value })}
          />
        </div>
        <div className="err" style={{ color: msg?.ok ? "var(--green)" : undefined }}>
          {msg?.texto || ""}
        </div>
        <div className="flex gap-2">
          <button className="btn" disabled={guardando} onClick={enviarForm}>
            {guardando ? "Guardando…" : form.id ? "Guardar cambios" : "Crear caja chica"}
          </button>
          {form.id && (
            <button className="btn ghost" onClick={() => setForm(FORM_VACIO)}>
              Cancelar
            </button>
          )}
        </div>
      </div>

      <div className="table-scroll">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Caja</TableHead>
              <TableHead>Responsable</TableHead>
              <TableHead className="text-right">Fondo</TableHead>
              <TableHead className="text-right">Gastado</TableHead>
              <TableHead className="text-right">Saldo</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {!cajas?.length ? (
              <TableRow>
                <TableCell colSpan={6} className="empty">
                  {vacio}
                </TableCell>
              </TableRow>
            ) : (
              cajas.map((c) => {
                const facturas = facturasPorCaja.get(c.id) || [];
                const saldo = c.montoFondo - gastado(c);
                return (
                  <Fragment key={c.id}>
                    <TableRow
                      className={`cursor-pointer ${c.activa ? "" : "opacity-60"}`}
                      onClick={() => setAbierta(abierta === c.id ? null : c.id)}
                    >
                      <TableCell>
                        {c.nombre}
                        {!c.activa && (
                          <span className="text-xs text-muted-foreground"> · cerrada</span>
                        )}
                        <div className="text-xs text-muted-foreground">
                          {facturas.length} factura(s)
                        </div>
                      </TableCell>
                      <TableCell>{c.responsable}</TableCell>
                      <TableCell className="text-right">{fmtCLP(c.montoFondo)}</TableCell>
                      <TableCell className="text-right">{fmtCLP(gastado(c))}</TableCell>
                      <TableCell
                        className="text-right font-medium"
                        style={{ color: saldo < 0 ? "var(--red)" : undefined }}
                      >
                        {fmtCLP(saldo)}
                      </TableCell>
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <span className="inline-flex gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setMsg(null);
                              setForm({
                                id: c.id,
                                nombre: c.nombre,
                                responsable: c.responsable,
                                monto: String(c.montoFondo),
                              });
                            }}
                          >
                            Editar
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={guardando}
                            onClick={() => guardar({ ...c, activa: !c.activa })}
                          >
                            {c.activa ? "Cerrar" : "Reabrir"}
                          </Button>
                        </span>
                      </TableCell>
                    </TableRow>
                    {abierta === c.id && (
                      <TableRow>
                        <TableCell colSpan={6}>
                          {facturas.length === 0 ? (
                            <div className="text-sm text-muted-foreground">
                              Sin facturas cargadas. En Facturas de compra, elige
                              &quot;Caja chica&quot; en &quot;¿Cómo se pagó?&quot; y luego esta caja.
                            </div>
                          ) : (
                            <ul className="text-sm">
                              {facturas.map((d) => (
                                <li key={d.id} className="flex justify-between gap-4 py-0.5">
                                  <span>
                                    {fechaCorta(d.fechaEmision)} · {nombreTipoDte(d.tipoDte)}{" "}
                                    {d.folio} · {d.razonSocialEmisor}
                                    {d.categoria ? (
                                      <span className="text-muted-foreground"> · {d.categoria}</span>
                                    ) : null}
                                  </span>
                                  <span>{fmtCLP(montoDoc(d))}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
