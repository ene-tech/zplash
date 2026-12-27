import { fmtCLP } from "@/lib/helpers";
import { totalesConIva, usoDeLoNuestro, type ConsumoNuestro } from "@/lib/logic";
import type { MateriaDeFabrica, MateriaPrima, RecepcionFabricaLinea } from "@/types";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtCantidad } from "./shared";

interface DesgloseCostoProps {
  materias: MateriaPrima[];
  /** Lo que salió de lo nuestro (lotes FIFO y mano de obra). */
  consumos: ConsumoNuestro[];
  totalPropias: number;
  deFabrica: MateriaDeFabrica[];
  totalMateriasFabrica: number;
  lineas: RecepcionFabricaLinea[];
  totalMaquila: number;
}

/** Una fabricación en dos cuentas separadas: el uso de lo nuestro (ya
 * comprado, no se paga de nuevo) y lo que hay que pagarle a la química. */
export default function DesgloseCosto({ materias, consumos, totalPropias, deFabrica, totalMateriasFabrica, lineas, totalMaquila }: DesgloseCostoProps) {
  const mpPorId = new Map(materias.map((m) => [m.id, m]));
  const usos = usoDeLoNuestro(consumos)
    .map((u) => ({ ...u, mp: mpPorId.get(u.materiaPrimaId) }))
    .sort((a, b) => b.monto - a.monto);
  const stock = usos.filter((u) => u.mp?.tipo !== "mano_obra");
  const manoObra = usos.filter((u) => u.mp?.tipo === "mano_obra");
  // Los totales se redondean por línea fabricada: la diferencia se muestra para que cada cuenta cuadre.
  const tolerancia = lineas.length + usos.length + deFabrica.length;
  const difNuestro = totalPropias - usos.reduce((s, u) => s + u.monto, 0);
  const difQuimica = totalMateriasFabrica - deFabrica.reduce((s, d) => s + d.monto, 0);
  const puestas = [...deFabrica].sort((a, b) => b.monto - a.monto);
  const conMaquila = lineas.filter((l) => l.maquila > 0).sort((a, b) => b.maquila - a.maquila);
  const { neto, iva, total } = totalesConIva(totalMaquila, totalMateriasFabrica);

  const filaUso = (u: (typeof usos)[number]) => (
    <Fila
      key={u.materiaPrimaId}
      label={u.mp?.nombre ?? "(borrada)"}
      cantidad={`${fmtCantidad(u.cantidad)} ${u.mp?.unidad ?? ""}`}
      precio={Math.round(u.monto / u.cantidad)}
      valor={u.monto}
    />
  );

  return (
    <div className="grid items-start gap-4 text-sm lg:grid-cols-2">
      <section className="rounded-lg border border-border p-3">
        <h4 className="font-semibold">Uso de nuestro stock</h4>
        <p className="mb-2 text-xs text-muted-foreground">Ya es nuestro: no se le paga a la química. Valores netos.</p>
        {usos.length === 0 && difNuestro === 0 ? (
          <p className="text-muted-foreground">No se usa nada nuestro.</p>
        ) : (
          <Table>
            <Encabezado />
            <TableBody>
              {stock.map(filaUso)}
              {manoObra.length > 0 && <Grupo titulo="Mano de obra nuestra (no es stock)" />}
              {manoObra.map(filaUso)}
              {difNuestro !== 0 && <Fila label={Math.abs(difNuestro) <= tolerancia ? "Redondeo" : "Mano de obra u otros sin detalle"} valor={difNuestro} suave />}
            </TableBody>
            <TableFooter>
              <Fila label="Total de lo nuestro" valor={totalPropias} fuerte />
            </TableFooter>
          </Table>
        )}
      </section>

      <section className="rounded-lg border border-border p-3">
        <h4 className="font-semibold">A pagar a la química</h4>
        <p className="mb-2 text-xs text-muted-foreground">Las materias primas que pone ella y su maquila.</p>
        {neto === 0 && deFabrica.length === 0 ? (
          <p className="text-muted-foreground">Nada que pagarle.</p>
        ) : (
          <Table>
            <Encabezado />
            <TableBody>
              {(deFabrica.length > 0 || totalMateriasFabrica > 0) && <Grupo titulo="Materias primas" />}
              {puestas.map((d, i) => (
                <Fila key={d.materiaPrimaId ?? i} label={d.nombre} cantidad={`${fmtCantidad(d.cantidad)} ${d.unidad}`} precio={d.precioUnitario} valor={d.monto} />
              ))}
              {difQuimica !== 0 && (
                <Fila
                  label={deFabrica.length === 0 ? "Sin detalle por materia prima" : Math.abs(difQuimica) <= tolerancia ? "Redondeo" : "Diferencia de precio"}
                  valor={difQuimica}
                  suave
                />
              )}
              {(deFabrica.length > 0 || totalMateriasFabrica > 0) && <Fila label="Subtotal materias primas" valor={totalMateriasFabrica} fuerte />}
              {conMaquila.length > 0 && <Grupo titulo="Maquila" />}
              {conMaquila.map((l, i) => (
                <Fila key={i} label={`Maquila ${l.nombre}`} cantidad={`${fmtCantidad(l.unidades)} un`} precio={Math.round(l.maquila / l.unidades)} valor={l.maquila} />
              ))}
              {conMaquila.length > 0 && <Fila label="Subtotal maquila" valor={totalMaquila} fuerte />}
            </TableBody>
            <TableFooter>
              <Fila label="Neto" valor={neto} />
              <Fila label="IVA 19%" valor={iva} />
              <Fila label="Total a pagar" valor={total} fuerte />
            </TableFooter>
          </Table>
        )}
      </section>
    </div>
  );
}

/** Alineado con style: el CSS global de th le gana a text-right. */
function Encabezado() {
  return (
    <TableHeader>
      <TableRow>
        <TableHead>Detalle</TableHead>
        <TableHead style={{ textAlign: "right" }}>Cantidad</TableHead>
        <TableHead style={{ textAlign: "right" }}>Precio</TableHead>
        <TableHead style={{ textAlign: "right" }}>Total</TableHead>
      </TableRow>
    </TableHeader>
  );
}

function Grupo({ titulo }: { titulo: string }) {
  return (
    <TableRow>
      <TableCell colSpan={4} className="text-xs text-muted-foreground">
        {titulo}
      </TableCell>
    </TableRow>
  );
}

/** Con cantidad y precio es un ítem; sin ellos (totales, redondeo) el nombre ocupa esas columnas. */
function Fila({ label, cantidad, precio, valor, suave, fuerte }: { label: string; cantidad?: string; precio?: number; valor: number; suave?: boolean; fuerte?: boolean }) {
  return (
    <TableRow className={fuerte ? "font-bold" : suave ? "text-muted-foreground" : ""}>
      <TableCell colSpan={cantidad === undefined ? 3 : 1} className="whitespace-normal">
        {label}
      </TableCell>
      {cantidad !== undefined && (
        <>
          <TableCell className="text-right tabular-nums">{cantidad}</TableCell>
          <TableCell className="text-right tabular-nums">{precio === undefined ? "" : fmtCLP(precio)}</TableCell>
        </>
      )}
      <TableCell className="text-right tabular-nums">{fmtCLP(valor)}</TableCell>
    </TableRow>
  );
}
