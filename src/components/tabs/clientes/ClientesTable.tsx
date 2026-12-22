import { normPlate } from "@/lib/helpers";
import type { NivelId } from "@/lib/helpers/niveles";
import type { Cliente } from "@/types";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { ClienteRow } from "./ClienteRow";

export function ClientesTable({
  clientes,
  suscripciones,
  niveles,
  onSortHeader,
  flecha,
  onInfo,
  onEditar,
  onEliminar,
}: {
  clientes: Cliente[];
  /** patente normalizada → estado de su suscripción Oneclick; null mientras carga. */
  suscripciones: Map<string, string> | null;
  /** id de ficha → categoría de rewards; null mientras carga el historial. */
  niveles: Map<string, NivelId> | null;
  onSortHeader: (campo: "vencimiento" | "visitas") => void;
  flecha: (campo: "vencimiento" | "visitas") => string;
  onInfo: (c: Cliente) => void;
  onEditar: (c: Cliente) => void;
  onEliminar: (c: Cliente) => void;
}) {
  return (
    <div className="table-scroll">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Patente</TableHead>
            <TableHead className="max-w-[140px]">Nombre</TableHead>
            <TableHead>Teléfono</TableHead>
            <TableHead className="col-mail">Mail</TableHead>
            <TableHead>Origen</TableHead>
            <TableHead>Plan</TableHead>
            <TableHead>Suscripción</TableHead>
            <TableHead className="cursor-pointer select-none" onClick={() => onSortHeader("vencimiento")}>
              Válido hasta (incluido){flecha("vencimiento")}
            </TableHead>
            <TableHead>Estado</TableHead>
            <TableHead>Categoría</TableHead>
            <TableHead className="cursor-pointer select-none" onClick={() => onSortHeader("visitas")}>
              Visitas{flecha("visitas")}
            </TableHead>
            <TableHead className="sticky right-0 z-10 w-0 bg-background" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {clientes.length === 0 ? (
            <TableRow>
              <TableCell colSpan={12}>
                <div className="empty">No hay clientes que coincidan</div>
              </TableCell>
            </TableRow>
          ) : (
            clientes.map((c) => (
              <ClienteRow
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
        </TableBody>
      </Table>
    </div>
  );
}
