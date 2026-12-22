import { memo } from "react";
import { estadoRenovacion, fmtTelefono, normPlate, planProgreso, planStatus, plateEstadoCls } from "@/lib/helpers";
import { NIVELES, type NivelId } from "@/lib/helpers/niveles";
import type { Cliente } from "@/types";
import NivelBadge from "@/components/NivelBadge";
import { ProgressBar } from "@/components/ui/progress-bar";
import MobileRowMenu from "@/components/tabs/MobileRowMenu";
import { MobileRecordCard, MobileRecordMeta } from "@/components/MobileRecordCard";
import { Info, Pencil, Trash2 } from "lucide-react";
import { IconoCambioPatentePendiente } from "./IconoCambioPatentePendiente";

const ClienteCard = memo(function ClienteCard({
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
    <MobileRecordCard
      onClick={() => onInfo(c)}
      title={<span className="mt-1.5 ml-1 block">{c.nombre}</span>}
      subtitle={
        <>
          <span className={`plate-tag ${plateEstadoCls(c)}`}>{c.patente || "Sin auto"}</span>{" "}
          {c.patentePendiente && <IconoCambioPatentePendiente patentePendiente={c.patentePendiente} />} ·{" "}
          {c.telefono ? fmtTelefono(c.telefono) : "Sin teléfono"}
        </>
      }
      menu={
        <MobileRowMenu
          actions={[
            { label: "Información adicional", icon: <Info />, onClick: () => onInfo(c) },
            { label: "Editar", icon: <Pencil />, onClick: () => onEditar(c) },
            { label: "Eliminar", icon: <Trash2 />, destructive: true, onClick: () => onEliminar(c) },
          ]}
        />
      }
      meta={
        <MobileRecordMeta
          left={
            <span className="inline-flex flex-wrap items-center gap-1.5">
              <span className={`status-pill ${st.cls}`}>{st.label}</span>
              {nivel && <NivelBadge id={nivel} nombre={NIVELES.find((n) => n.id === nivel)?.nombre ?? nivel} chico />}
            </span>
          }
          right={
            <>
              <div className="font-medium">{c.plan || "Sin plan"}</div>
              <div className="text-muted-foreground">{ra.label}</div>
              <div className="text-muted-foreground">
                {c.visitas || 0} visita{c.visitas === 1 ? "" : "s"}
              </div>
            </>
          }
        />
      }
    >
      {prog !== null && (
        <div className="mt-2 flex items-center gap-2">
          <span className="shrink-0 text-[10px] tracking-wide text-muted-foreground uppercase">Plan</span>
          <ProgressBar value={prog} tone={st.cls} className="flex-1" />
          <span className="w-9 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{prog}%</span>
        </div>
      )}
    </MobileRecordCard>
  );
});

// Mobile: lista compacta de 2-3 líneas por fila en vez de la tabla ancha (que
// en pantallas angostas obligaba a hacer scroll horizontal para llegar a las
// acciones) — así entran muchos más registros por pantalla.
export function ClientesMobileList({
  clientes,
  suscripciones,
  niveles,
  onInfo,
  onEditar,
  onEliminar,
}: {
  clientes: Cliente[];
  /** patente normalizada → estado de su suscripción Oneclick; null mientras carga. */
  suscripciones: Map<string, string> | null;
  /** id de ficha → categoría de rewards; null mientras carga el historial. */
  niveles: Map<string, NivelId> | null;
  onInfo: (c: Cliente) => void;
  onEditar: (c: Cliente) => void;
  onEliminar: (c: Cliente) => void;
}) {
  return (
    <div className="flex flex-col gap-2 [&>*]:rounded-lg [&>*]:border [&>*]:border-border [&>*]:bg-card">
      {clientes.length === 0 ? (
        <div className="empty">No hay clientes que coincidan</div>
      ) : (
        clientes.map((c) => (
          <ClienteCard
            key={c.id}
            cliente={c}
            estadoOneclick={suscripciones?.get(normPlate(c.patente))}
            nivel={niveles?.get(c.id)}
            onInfo={onInfo}
            onEditar={onEditar}
            onEliminar={onEliminar}
          />
        ))
      )}
    </div>
  );
}
