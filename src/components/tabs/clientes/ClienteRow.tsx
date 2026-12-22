import { memo } from "react";
import { estadoRenovacion, fmtTelefono, fmtVencimiento, planProgreso, planStatus, plateEstadoCls } from "@/lib/helpers";
import { NIVELES, type NivelId } from "@/lib/helpers/niveles";
import { ETIQUETA_ORIGEN, type Cliente } from "@/types";
import NivelBadge from "@/components/NivelBadge";
import { TableRow, TableCell } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { ProgressBar } from "@/components/ui/progress-bar";
import { Info, Pencil, Trash2 } from "lucide-react";
import { IconoCambioPatentePendiente } from "./IconoCambioPatentePendiente";

// Fila memoizada: al filtrar (p.ej. escribir en el buscador) `filtered`
// contiene los mismos objetos Cliente que antes, solo en otro subconjunto —
// sin memo, React igual reconciliaba y repintaba las miles de filas que ya
// estaban en pantalla en cada tecla. Con memo, una fila cuyo `cliente` no
// cambió de referencia entre renders se salta por completo.
export const ClienteRow = memo(function ClienteRow({
  cliente: c,
  estadoOneclick,
  nivel,
  onInfo,
  onEditar,
  onEliminar,
}: {
  cliente: Cliente;
  estadoOneclick?: string;
  /** Categoría de rewards; undefined mientras carga el historial. */
  nivel?: NivelId;
  onInfo: (c: Cliente) => void;
  onEditar: (c: Cliente) => void;
  onEliminar: (c: Cliente) => void;
}) {
  const st = planStatus(c);
  const prog = planProgreso(c);
  const ra = estadoRenovacion(c, estadoOneclick);
  return (
    <TableRow className="cursor-pointer" onClick={() => onInfo(c)}>
      <TableCell className={`plate-tag ${plateEstadoCls(c)}`}>
        <span className="inline-flex items-center gap-1">
          {c.patente || "Sin auto"}
          {c.patentePendiente && <IconoCambioPatentePendiente patentePendiente={c.patentePendiente} />}
        </span>
      </TableCell>
      <TableCell className="max-w-[140px] truncate" title={c.nombre}>{c.nombre}</TableCell>
      <TableCell>{c.telefono ? fmtTelefono(c.telefono) : "-"}</TableCell>
      <TableCell className="col-mail" title={c.email || ""}>{c.email || "-"}</TableCell>
      <TableCell>{ETIQUETA_ORIGEN[c.origen || "LOCAL"] || c.origen}</TableCell>
      <TableCell>{c.plan || "-"}</TableCell>
      <TableCell>
        <span className={`status-pill ${ra.cls}`}>{ra.label}</span>
      </TableCell>
      <TableCell>
        <div>{c.vencimiento ? fmtVencimiento(c.vencimiento) : "-"}</div>
        {prog !== null && (
          <div className="mt-1 flex items-center gap-1.5">
            <ProgressBar value={prog} tone={st.cls} className="w-16" />
            <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">{prog}%</span>
          </div>
        )}
      </TableCell>
      <TableCell>
        <span className={`status-pill ${st.cls}`}>{st.label}</span>
      </TableCell>
      <TableCell>
        {nivel ? <NivelBadge id={nivel} nombre={NIVELES.find((n) => n.id === nivel)?.nombre ?? nivel} chico /> : <span className="text-muted-foreground">…</span>}
      </TableCell>
      <TableCell className="tabular-nums">{c.visitas || 0}</TableCell>
      <TableCell className="sticky right-0 z-10 bg-background">
        {/* stopPropagation: la fila entera ahora abre la ficha al pinchar
            (ver TableRow arriba) — sin esto, cualquiera de estos tres
            botones también disparaba onInfo por el burbujeo del click. */}
        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          <Button variant="ghost" size="icon-sm" title="Información adicional" aria-label="Información adicional" onClick={() => onInfo(c)}>
            <Info />
          </Button>
          <Button variant="ghost" size="icon-sm" title="Editar" aria-label="Editar" onClick={() => onEditar(c)}>
            <Pencil />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            title="Eliminar"
            aria-label="Eliminar"
            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={() => onEliminar(c)}
          >
            <Trash2 />
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
});
