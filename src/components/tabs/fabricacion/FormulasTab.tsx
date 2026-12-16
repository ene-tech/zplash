"use client";

import { useState } from "react";
import { toast } from "sonner";
import PriceInput from "@/components/PriceInput";
import { useApp } from "@/context/AppContext";
import { fmtCLP } from "@/lib/helpers";
import { compararCategoria, costoEstimadoPorUnidad, costoMezclaPorLitro, esDeZuper, redondearCantidad, SIN_CATEGORIA } from "@/lib/logic";
import { eliminarFormula, eliminarPresentacion, guardarFormula, guardarPresentacion } from "@/lib/serverActions";
import type { Formula, Presentacion } from "@/types";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Copy, Pencil, Trash2, X } from "lucide-react";
import SelectFab from "./SelectFab";
import { aTexto, fmtCantidad, fmtFormato, fmtFormatoCompra, parseDecimal, type FabricacionTabProps } from "./shared";

export default function FormulasTab({ datos, recargar }: FabricacionTabProps) {
  const { data, patchUi } = useApp();
  const [editando, setEditando] = useState<Formula | null>(null);
  const [presEditando, setPresEditando] = useState<Presentacion | null>(null);
  const mpPorId = new Map(datos.materiasPrimas.map((m) => [m.id, m]));
  const destinoNombre = (p: Presentacion) =>
    p.productoId
      ? data.productos.find((x) => x.id === p.productoId)?.detalle || "(producto borrado)"
      : data.insumos.find((x) => x.id === p.insumoId)?.nombre || "(insumo borrado)";

  const confirmar = (mensaje: string, accion: () => Promise<{ ok: boolean; error?: string }>) =>
    patchUi({
      modal: {
        type: "confirm",
        mensaje,
        danger: true,
        onConfirm: async () => {
          const r = await accion();
          if (!r.ok) return void toast.error(r.error || "No se pudo eliminar");
          await recargar();
        },
      },
    });

  return (
    <div>
      <div className="toolbar">
        <p className="text-sm text-muted-foreground" style={{ flex: 1 }}>
          La fórmula es la mezcla en % del volumen. Cada presentación (20 L, 1 L, 500 ml…) dice a qué producto o insumo suma stock, su maquila
          por unidad y sus envases.
        </p>
        <button className="btn" onClick={() => setEditando({ id: "", nombre: "", componentes: [] })}>
          + Nueva fórmula
        </button>
      </div>

      {datos.formulas.length === 0 ? (
        <div className="empty">Todavía no hay fórmulas</div>
      ) : (
        <div className="grid gap-6">
          {agruparPorCategoria(datos.formulas).map((g) => (
            <section key={g.titulo}>
              <h3 className="mb-2 font-semibold">
                {g.titulo} <span className="font-normal text-muted-foreground">({g.formulas.length})</span>
              </h3>
              <div className="grid gap-3 lg:grid-cols-2">
                {g.formulas.map((f) => {
                  const mezcla = f.componentes.filter((c) => c.cantidadPorUnidad === undefined);
                  const items = f.componentes.filter((c) => c.cantidadPorUnidad !== undefined);
                  const suma = mezcla.reduce((s, c) => s + c.porcentaje, 0);
                  const pres = datos.presentaciones.filter((p) => p.formulaId === f.id);
                  const porLitro = costoMezclaPorLitro(f, datos.materiasPrimas, datos.lotes);
                  return (
                    <div key={f.id} className="rounded-lg border border-border bg-card p-3 text-sm">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <strong>{f.nombre}</strong>
                        <div className="flex gap-1">
                          <Button variant="ghost" size="icon-sm" title="Editar fórmula" aria-label="Editar fórmula" onClick={() => setEditando(f)}>
                            <Pencil />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title="Copiar fórmula"
                            aria-label="Copiar fórmula"
                            onClick={() => setEditando({ ...f, id: "", nombre: `${f.nombre} (copia)`, componentes: f.componentes.map((c) => ({ ...c, id: "" })) })}
                          >
                            <Copy />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title="Eliminar fórmula"
                            aria-label="Eliminar fórmula"
                            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                            onClick={() => confirmar(`¿Eliminar la fórmula ${f.nombre} y sus presentaciones? Las recepciones ya registradas no cambian.`, () => eliminarFormula(f.id))}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      </div>
                      <div className="flex justify-between gap-2 text-xs text-muted-foreground">
                        <span>Producto</span>
                        <span className="flex gap-3">
                          <span className="w-14 text-right">%</span>
                          <span className="w-20 text-right">Costo por L</span>
                        </span>
                      </div>
                      {mezcla.map((c) => {
                        const linea = porLitro.detalle.find((d) => d.materiaPrimaId === c.materiaPrimaId);
                        return (
                          <div key={c.id} className="flex justify-between gap-2">
                            <span>{mpPorId.get(c.materiaPrimaId)?.nombre || "?"}</span>
                            <span className="flex gap-3">
                              <span className="w-14 text-right">{fmtCantidad(c.porcentaje)}%</span>
                              <span className={`w-20 text-right ${linea?.sinPrecio ? "text-destructive" : ""}`}>
                                {linea?.sinPrecio ? "sin costo" : fmtCLP(Math.round(linea?.costo ?? 0))}
                              </span>
                            </span>
                          </div>
                        );
                      })}
                      <div className="flex justify-between gap-2 border-t border-border pt-1">
                        <span className="font-medium">Total mezcla</span>
                        <span className="flex gap-3">
                          <span className={`w-14 text-right ${Math.abs(suma - 100) > 0.01 ? "text-destructive" : "text-muted-foreground"}`}>{fmtCantidad(suma)}%</span>
                          <strong className="w-20 text-right">{fmtCLP(porLitro.total)}</strong>
                        </span>
                      </div>
                      {porLitro.sinPrecio && <div className="text-right text-xs text-destructive">Total incompleto: falta costo de algún producto</div>}
                      {items.length > 0 && (
                        <div className="mt-2">
                          <div className="flex justify-between gap-2 text-xs text-muted-foreground">
                            <span>Insumos y mano de obra</span>
                            <span className="flex gap-3">
                              <span className="w-14 text-right">Cant.</span>
                              <span className="w-20 text-right">Costo por un.</span>
                            </span>
                          </div>
                          {items.map((c) => {
                            const mp = mpPorId.get(c.materiaPrimaId);
                            const linea = porLitro.items.find((d) => d.materiaPrimaId === c.materiaPrimaId);
                            return (
                              <div key={c.id} className="flex justify-between gap-2">
                                <span>{mp?.nombre || "?"}</span>
                                <span className="flex gap-3">
                                  <span className="w-14 text-right">
                                    {fmtCantidad(c.cantidadPorUnidad!)} {mp?.unidad}
                                  </span>
                                  <span className={`w-20 text-right ${linea?.sinPrecio ? "text-destructive" : ""}`}>
                                    {linea?.sinPrecio ? "sin costo" : fmtCLP(Math.round(linea?.costo ?? 0))}
                                  </span>
                                </span>
                              </div>
                            );
                          })}
                          <div className="flex justify-between gap-2 border-t border-border pt-1">
                            <span className="font-medium">Total por unidad</span>
                            <strong className="w-20 text-right">{fmtCLP(porLitro.totalItems)}</strong>
                          </div>
                          {porLitro.itemsSinPrecio && <div className="text-right text-xs text-destructive">Total incompleto: falta costo de algún ítem</div>}
                        </div>
                      )}
                      {f.notas && <div className="mt-1 text-muted-foreground">{f.notas}</div>}

                      <div className="mt-3 border-t border-border pt-2">
                        <div className="mb-1 flex items-center justify-between">
                          <span className="font-medium">Presentaciones</span>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setPresEditando({ id: "", formulaId: f.id, mlPorUnidad: 0, maquilaPorUnidad: 0, activa: true, componentes: [] })}
                          >
                            + Presentación
                          </Button>
                        </div>
                        {pres.length === 0 && <div className="text-muted-foreground">Sin presentaciones: no se puede recibir todavía.</div>}
                        {pres.map((p) => {
                          const costo = costoEstimadoPorUnidad(p, f, datos.materiasPrimas, datos.lotes);
                          return (
                            <div key={p.id} className={`flex items-start justify-between gap-2 border-b border-border py-1.5 ${p.activa ? "" : "opacity-50"}`}>
                              <div className="min-w-0 flex-1">
                                <div>
                                  {destinoNombre(p)} <span className="text-muted-foreground">· {fmtFormato(p.mlPorUnidad)} · {p.productoId ? "tienda" : "insumo"}</span>
                                </div>
                                <div className="mt-1 grid gap-0.5 text-muted-foreground">
                                  {costo.detalle.map((d) => {
                                    const mp = mpPorId.get(d.materiaPrimaId);
                                    return (
                                      <div key={`${d.parte}-${d.materiaPrimaId}`} className="flex justify-between gap-3">
                                        <span>
                                          {mp?.nombre || "?"} · {fmtFormatoCompra(d.cantidad, mp?.unidad || "")}
                                        </span>
                                        <span className={d.sinPrecio ? "text-destructive" : ""}>{d.sinPrecio ? "sin costo" : fmtCLP(Math.round(d.costo))}</span>
                                      </div>
                                    );
                                  })}
                                  <div className="flex justify-between gap-3">
                                    <span>Maquila</span>
                                    <span>{fmtCLP(p.maquilaPorUnidad)}</span>
                                  </div>
                                  <div className="flex justify-between gap-3 border-t border-border pt-0.5">
                                    <span>Costo estimado por unidad</span>
                                    <strong className="text-foreground">{fmtCLP(costo.total)}</strong>
                                  </div>
                                  {costo.sinPrecio && <span className="text-destructive">Falta costo de algún producto</span>}
                                </div>
                              </div>
                              <div className="flex gap-1">
                                <Button variant="ghost" size="icon-sm" aria-label="Editar presentación" onClick={() => setPresEditando(p)}>
                                  <Pencil />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  aria-label="Eliminar presentación"
                                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                  onClick={() => confirmar(`¿Eliminar la presentación de ${destinoNombre(p)}?`, () => eliminarPresentacion(p.id))}
                                >
                                  <Trash2 />
                                </Button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {editando && <FormulaDialog formula={editando} onClose={() => setEditando(null)} datos={datos} recargar={recargar} />}
      {presEditando && <PresentacionDialog pres={presEditando} onClose={() => setPresEditando(null)} datos={datos} recargar={recargar} />}
    </div>
  );
}

interface FilaComponente {
  materiaPrimaId: string;
  valor: string;
}

function FilasComponentes({
  filas,
  setFilas,
  materias,
  sufijo,
  agregar,
}: {
  filas: FilaComponente[];
  setFilas: (f: FilaComponente[]) => void;
  materias: { id: string; nombre: string; unidad: string }[];
  sufijo: (mpId: string) => string;
  agregar: string;
}) {
  const setFila = (i: number, cambio: Partial<FilaComponente>) => setFilas(filas.map((f, j) => (j === i ? { ...f, ...cambio } : f)));
  return (
    <>
      {filas.map((f, i) => (
        <div key={i} className="flex items-center gap-2">
          <SelectFab
            className="w-full min-w-0 flex-1"
            value={f.materiaPrimaId}
            onChange={(v) => setFila(i, { materiaPrimaId: v })}
            placeholder="Elegir…"
            opciones={materias.map((m) => ({ value: m.id, label: m.nombre }))}
          />
          <Input className="w-24" inputMode="decimal" value={f.valor} onChange={(e) => setFila(i, { valor: e.target.value })} />
          <span className="w-8 text-sm">{sufijo(f.materiaPrimaId)}</span>
          <Button variant="ghost" size="icon-sm" aria-label="Quitar" onClick={() => setFilas(filas.filter((_, j) => j !== i))}>
            <X />
          </Button>
        </div>
      ))}
      <div>
        <Button variant="outline" size="sm" onClick={() => setFilas([...filas, { materiaPrimaId: "", valor: "" }])}>
          {agregar}
        </Button>
      </div>
    </>
  );
}

/** Categorías en orden alfabético, "Sin categoría" al final; dentro, por nombre. */
function agruparPorCategoria(formulas: Formula[]): { titulo: string; formulas: Formula[] }[] {
  const grupos = new Map<string, Formula[]>();
  for (const f of formulas) {
    const titulo = f.categoria || SIN_CATEGORIA;
    grupos.set(titulo, [...(grupos.get(titulo) ?? []), f]);
  }
  return [...grupos]
    .sort(([a], [b]) => compararCategoria(a, b))
    .map(([titulo, fs]) => ({ titulo, formulas: fs.sort((a, b) => a.nombre.localeCompare(b.nombre)) }));
}

function FormulaDialog({ formula, onClose, datos, recargar }: { formula: Formula; onClose: () => void } & FabricacionTabProps) {
  const [nombre, setNombre] = useState(formula.nombre);
  const [categoria, setCategoria] = useState(formula.categoria || "");
  const [notas, setNotas] = useState(formula.notas || "");
  const categorias = [...new Set(datos.formulas.flatMap((f) => (f.categoria ? [f.categoria] : [])))].sort((a, b) => a.localeCompare(b));
  // Mezcla en % (materias primas) e ítems por unidad (insumos y mano de obra).
  const [filas, setFilas] = useState<FilaComponente[]>(
    formula.componentes.filter((c) => c.cantidadPorUnidad === undefined).map((c) => ({ materiaPrimaId: c.materiaPrimaId, valor: aTexto(c.porcentaje) }))
  );
  const [filasItems, setFilasItems] = useState<FilaComponente[]>(
    formula.componentes.filter((c) => c.cantidadPorUnidad !== undefined).map((c) => ({ materiaPrimaId: c.materiaPrimaId, valor: aTexto(c.cantidadPorUnidad!) }))
  );
  const [guardando, setGuardando] = useState(false);
  const usadas = new Set([...filas, ...filasItems].map((f) => f.materiaPrimaId));
  const disponibles = datos.materiasPrimas.filter((m) => m.activa || usadas.has(m.id));
  const materias = disponibles.filter((m) => m.tipo === "materia_prima" || filas.some((f) => f.materiaPrimaId === m.id));
  const materiasItems = disponibles.filter((m) => m.tipo !== "materia_prima" || filasItems.some((f) => f.materiaPrimaId === m.id));
  const unidad = (id: string) => datos.materiasPrimas.find((m) => m.id === id)?.unidad || "";
  const suma = filas.reduce((s, f) => s + parseDecimal(f.valor), 0);

  const guardar = async () => {
    setGuardando(true);
    const r = await guardarFormula({
      id: formula.id,
      nombre,
      categoria,
      notas,
      componentes: [
        ...filas.map((f) => ({ id: "", materiaPrimaId: f.materiaPrimaId, porcentaje: parseDecimal(f.valor) })),
        ...filasItems.map((f) => ({ id: "", materiaPrimaId: f.materiaPrimaId, porcentaje: 0, cantidadPorUnidad: parseDecimal(f.valor) })),
      ],
    });
    setGuardando(false);
    if (!r.ok) return toast.error(r.error);
    await recargar();
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{formula.id ? "Editar fórmula" : formula.componentes.length ? "Copiar fórmula" : "Nueva fórmula"}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="f-nombre">Nombre</Label>
            <Input id="f-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej: Limpia vidrios" autoFocus />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="f-categoria">Categoría</Label>
            <Input id="f-categoria" value={categoria} onChange={(e) => setCategoria(e.target.value)} placeholder="Ej: Tienda ZUPER, Insumos lavado" />
            {categorias.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {categorias.map((c) => (
                  <Button key={c} type="button" variant={c === categoria.trim() ? "default" : "outline"} size="sm" onClick={() => setCategoria(c)}>
                    {c}
                  </Button>
                ))}
              </div>
            )}
          </div>
          <div className="grid gap-1.5">
            <Label>Mezcla (% del volumen)</Label>
            <FilasComponentes filas={filas} setFilas={setFilas} materias={materias} sufijo={() => "%"} agregar="+ Componente" />
            <span className={`text-right text-sm ${suma > 100 ? "text-destructive" : "text-muted-foreground"}`}>Suma: {fmtCantidad(suma)}%</span>
          </div>
          <div className="grid gap-1.5">
            <Label>Insumos y mano de obra (por unidad producida)</Label>
            <FilasComponentes filas={filasItems} setFilas={setFilasItems} materias={materiasItems} sufijo={unidad} agregar="+ Insumo o mano de obra" />
            <span className="text-xs text-muted-foreground">Ej: 1 un de frasco, 1 un de etiqueta, 0,05 hr de mano de obra. Se suman a todas las presentaciones de esta fórmula.</span>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="f-notas">Notas</Label>
            <Input id="f-notas" value={notas} onChange={(e) => setNotas(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={guardar} disabled={guardando}>
            Guardar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PresentacionDialog({ pres, onClose, datos, recargar }: { pres: Presentacion; onClose: () => void } & FabricacionTabProps) {
  const { data } = useApp();
  const [destino, setDestino] = useState(pres.productoId ? `p:${pres.productoId}` : pres.insumoId ? `i:${pres.insumoId}` : "");
  // El tamaño se escribe en litros o ml (desde 1 L arranca en litros) y se guarda en ml.
  const [enL, setEnL] = useState(pres.mlPorUnidad >= 1000);
  const [tamano, setTamano] = useState(pres.mlPorUnidad ? aTexto(redondearCantidad(pres.mlPorUnidad >= 1000 ? pres.mlPorUnidad / 1000 : pres.mlPorUnidad)) : "");
  const ml = redondearCantidad(parseDecimal(tamano) * (enL ? 1000 : 1));
  // Cambiar litros <-> ml convierte lo escrito, para no reinterpretarlo.
  const cambiarEnL = (v: boolean) => {
    if (v === enL) return;
    if (ml > 0) setTamano(aTexto(redondearCantidad(v ? ml / 1000 : ml)));
    setEnL(v);
  };
  const [maquila, setMaquila] = useState(pres.maquilaPorUnidad ? String(pres.maquilaPorUnidad) : "");
  const [activa, setActiva] = useState(pres.activa);
  const [filas, setFilas] = useState<FilaComponente[]>(pres.componentes.map((c) => ({ materiaPrimaId: c.materiaPrimaId, valor: aTexto(c.cantidadPorUnidad) })));
  const [guardando, setGuardando] = useState(false);

  // Un producto/insumo con presentación no se ofrece para otra (son unique).
  // Solo se fabrica marca propia: se ofrecen los de proveedor ZUPER (el destino
  // actual se sigue mostrando para no dejar el select en blanco; el servidor
  // rechaza guardarlo si no es ZUPER).
  const ocupados = new Set(datos.presentaciones.filter((p) => p.id !== pres.id).flatMap((p) => [p.productoId, p.insumoId]));
  const prods = data.productos.filter((p) => (p.id === pres.productoId || (esDeZuper(p) && p.activo)) && !ocupados.has(p.id)).sort((a, b) => a.detalle.localeCompare(b.detalle));
  const ins = data.insumos.filter((i) => (i.id === pres.insumoId || (esDeZuper(i) && i.activo)) && !ocupados.has(i.id)).sort((a, b) => a.nombre.localeCompare(b.nombre));
  const materias = datos.materiasPrimas.filter((m) => m.activa || filas.some((f) => f.materiaPrimaId === m.id));
  const unidad = (id: string) => datos.materiasPrimas.find((m) => m.id === id)?.unidad || "";

  const guardar = async () => {
    setGuardando(true);
    const r = await guardarPresentacion({
      id: pres.id,
      formulaId: pres.formulaId,
      productoId: destino.startsWith("p:") ? destino.slice(2) : undefined,
      insumoId: destino.startsWith("i:") ? destino.slice(2) : undefined,
      mlPorUnidad: ml,
      maquilaPorUnidad: Number(maquila) || 0,
      activa,
      componentes: filas.map((f) => ({ id: "", materiaPrimaId: f.materiaPrimaId, cantidadPorUnidad: parseDecimal(f.valor) })),
    });
    setGuardando(false);
    if (!r.ok) return toast.error(r.error);
    await recargar();
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{pres.id ? "Editar presentación" : "Nueva presentación"}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="p-destino">Suma stock a</Label>
            <SelectFab
              id="p-destino"
              value={destino}
              onChange={setDestino}
              placeholder="Elegir…"
              opciones={[
                ...prods.map((p) => ({ value: `p:${p.id}`, label: p.detalle, grupo: "Productos de la tienda (POS)" })),
                ...ins.map((i) => ({ value: `i:${i.id}`, label: i.nombre, grupo: "Insumos del lavado" })),
              ]}
            />
            <span className="text-xs text-muted-foreground">Solo aparecen los de proveedor ZUPER. Si no está, créalo (o asígnale ese proveedor) en Inventario (Productos o Insumos).</span>
          </div>
          <div className="grid grid-cols-[1fr_7rem] gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="p-ml">Tamaño de la presentación ({enL ? "litros" : "ml"} por unidad)</Label>
              <Input id="p-ml" inputMode="decimal" value={tamano} onChange={(e) => setTamano(e.target.value)} placeholder={enL ? "Ej: 1, 5, 20" : "Ej: 120, 500"} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="p-ml-unidad">Unidad</Label>
              <SelectFab
                id="p-ml-unidad"
                value={enL ? "L" : "ml"}
                onChange={(v) => cambiarEnL(v === "L")}
                opciones={[
                  { value: "L", label: "Litros" },
                  { value: "ml", label: "ml" },
                ]}
              />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label>Maquila neta por unidad</Label>
            <PriceInput value={maquila} onChange={setMaquila} className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm" />
          </div>
          <div className="grid gap-1.5">
            <Label>Insumos y mano de obra por unidad (frasco, atomizador, etiqueta, horas…)</Label>
            <FilasComponentes filas={filas} setFilas={setFilas} materias={materias} sufijo={unidad} agregar="+ Envase" />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={activa} onCheckedChange={(c) => setActiva(c === true)} />
            Activa
          </label>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={guardar} disabled={guardando}>
            Guardar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
