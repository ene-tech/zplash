"use client";

import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/context/AppContext";
import { facturasEmitidas, MODULOS_NOTA_CREDITO, type FacturaEmitida } from "@/lib/logic";
import { fmtCLP, fmtFecha, formatRut, isValidRut } from "@/lib/helpers";
import { cambiarBoletaAFactura, listarCambiosBoletaFactura, reintentarFacturaCambioBoleta, type DatosCambioBoleta } from "@/lib/serverActions";
import { NotaCreditoDialog } from "@/components/tabs/FacturasTab";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { FileText } from "lucide-react";
import type { CambioBoletaFactura } from "@/types";

// Contabilidad → Notas de crédito. Dos funciones:
// 1) Cambio de boleta a factura: la boleta (del POS, fuera de la app) se anula
//    con una nota de crédito por un lavado y se emite una factura por el mismo
//    monto (ver cambiarBoletaAFactura en @/lib/facturacion).
// 2) Anular factura: nota de crédito que anula completa una factura emitida
//    por la app (la misma que ofrece la pestaña Facturas).
// La lista junta ambas: los cambios salen de cambios_boleta_factura y las
// facturas anuladas, de las ventas (facturasEmitidas).

function hoy(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// La fecha de la boleta es "AAAA-MM-DD" sin hora: fmtFecha la leería como
// medianoche UTC y en Chile mostraría el día anterior.
const fmtDia = (d: string) => d.split("-").reverse().join("-");

function LinkPdf({ folio, tipo }: { folio?: number; tipo: 33 | 61 }) {
  if (folio === undefined) return <span className="text-muted-foreground">-</span>;
  if (folio === 0)
    return (
      <span className="text-muted-foreground" title="Se mandó al SII sin respuesta: revisarla en SimpleFactura">
        Sin confirmar
      </span>
    );
  return (
    <a
      href={`/api/facturas/${folio}/pdf${tipo === 61 ? "?tipo=61" : ""}`}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline"
    >
      <FileText className="size-4" />
      {tipo === 61 ? "NC" : "Factura"} {folio}
    </a>
  );
}

const esCampoBoleta = (k: string) => k === "boletaFolio" || k === "boletaFecha" || k === "monto";

const FORM_VACIO = { boletaFolio: "", boletaFecha: "", monto: "", rut: "", razonSocial: "", giro: "", direccion: "", comuna: "", ciudad: "", email: "" };
type Form = typeof FORM_VACIO;

const formDe = (c: CambioBoletaFactura): Form => ({
  boletaFolio: String(c.boletaFolio),
  boletaFecha: c.boletaFecha,
  monto: String(c.monto),
  rut: c.rut,
  razonSocial: c.razonSocial,
  giro: c.giro,
  direccion: c.direccion,
  comuna: c.comuna || "",
  ciudad: c.ciudad || "",
  email: c.email || "",
});

// Con `reintento`: la nota de crédito ya salió y la factura no. La boleta
// queda fija; los datos de la empresa se pueden corregir antes de reintentar.
function CambioBoletaDialog({ reintento, onCerrar, onHecho }: { reintento?: CambioBoletaFactura; onCerrar: () => void; onHecho: (c: CambioBoletaFactura) => void }) {
  const { data } = useApp();
  const [form, setForm] = useState<Form>(reintento ? formDe(reintento) : { ...FORM_VACIO, boletaFecha: hoy() });
  const [confirmando, setConfirmando] = useState(false);
  const [emitiendo, setEmitiendo] = useState(false);
  const [err, setErr] = useState("");

  const set = (k: keyof Form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  // Al escribir un RUT de una empresa registrada se completan sus datos.
  const completarDesdeEmpresa = () => {
    const rut = formatRut(form.rut);
    const e = data.empresas.find((x) => formatRut(x.rut) === rut);
    if (!e) return setForm((f) => ({ ...f, rut }));
    const contacto = e.contactoClienteId ? data.clientes.find((c) => c.id === e.contactoClienteId) : undefined;
    setForm((f) => ({
      ...f,
      rut,
      razonSocial: f.razonSocial || e.razonSocial,
      giro: f.giro || e.giro || "",
      direccion: f.direccion || e.direccion || "",
      comuna: f.comuna || e.comuna || "",
      ciudad: f.ciudad || e.ciudad || "",
      email: f.email || contacto?.email || "",
    }));
  };

  const monto = Math.round(Number(form.monto));
  const validar = (): string => {
    if (!(Number(form.boletaFolio) > 0)) return "Falta el folio de la boleta";
    if (!form.boletaFecha) return "Falta la fecha de la boleta";
    if (!(monto > 0)) return "Falta el monto de la boleta";
    if (!isValidRut(form.rut)) return "RUT inválido";
    if (!form.razonSocial.trim() || !form.giro.trim() || !form.direccion.trim()) return "Faltan razón social, giro o dirección";
    return "";
  };

  const emitir = async () => {
    setEmitiendo(true);
    setErr("");
    const datos: DatosCambioBoleta = { ...form, boletaFolio: Number(form.boletaFolio), monto };
    const r = await (reintento ? reintentarFacturaCambioBoleta(reintento.id, datos) : cambiarBoletaAFactura(datos)).catch((x) => ({
      ok: false as const,
      error: String(x),
      cambio: undefined,
    }));
    setEmitiendo(false);
    if (!r.ok) {
      if (r.cambio) onHecho(r.cambio);
      // La boleta ya quedó registrada (con NC o sin confirmar): este formulario
      // no puede volver a emitirla; lo que falte se sigue desde la lista.
      if (r.cambio && !reintento) {
        window.alert(r.error);
        return onCerrar();
      }
      setConfirmando(false);
      return setErr(r.error);
    }
    const correo = !r.correo ? "Sin correo para enviarla." : r.correo.ok ? `Enviada a ${r.correo.email}.` : `No se envió por correo: ${r.correo.error}.`;
    window.alert(`Boleta N° ${r.cambio.boletaFolio} anulada con la nota de crédito N° ${r.cambio.notaCreditoFolio} y reemplazada por la factura N° ${r.cambio.facturaFolio}. ${correo}`);
    onHecho(r.cambio);
    onCerrar();
  };

  const campo = (k: keyof Form, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="field">
      <Label htmlFor={`cbf-${k}`}>{label}</Label>
      <input id={`cbf-${k}`} value={form[k]} onChange={(e) => set(k, e.target.value)} disabled={confirmando || (!!reintento && esCampoBoleta(k))} {...props} />
    </div>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && !emitiendo && onCerrar()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{reintento ? `Emitir factura · Boleta N° ${reintento.boletaFolio}` : "Cambiar boleta a factura"}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          {reintento
            ? `La boleta ya está anulada con la nota de crédito N° ${reintento.notaCreditoFolio}; falta la factura. Corrija los datos de la empresa si el SII los rechazó.`
            : "Se emite una nota de crédito que anula la boleta (1 lavado por el total) y una factura a la empresa por el mismo monto."}
        </p>
        <div className="grid grid-cols-1 gap-x-3 sm:grid-cols-3">
          {campo("boletaFolio", "Folio boleta", { inputMode: "numeric", placeholder: "Ej: 12345" })}
          {campo("boletaFecha", "Fecha boleta", { type: "date", max: hoy() })}
          {campo("monto", "Monto (IVA incl.)", { inputMode: "numeric", placeholder: "Ej: 15990" })}
        </div>
        <div className="grid grid-cols-1 gap-x-3 sm:grid-cols-2">
          {campo("rut", "RUT empresa", { onBlur: completarDesdeEmpresa, placeholder: "76.123.456-7" })}
          {campo("razonSocial", "Razón social")}
          {campo("giro", "Giro", { maxLength: 40 })}
          {campo("direccion", "Dirección", { maxLength: 70 })}
          {campo("comuna", "Comuna", { maxLength: 20, placeholder: "Temuco" })}
          {campo("ciudad", "Ciudad", { maxLength: 20, placeholder: "Temuco" })}
        </div>
        {campo("email", "Correo para enviar la factura (opcional)", { type: "email" })}
        {confirmando && (
          <p className="text-sm">
            {reintento ? "Se facturará" : <>Se anulará la boleta N° <strong>{form.boletaFolio}</strong> del {fmtDia(form.boletaFecha)} y se facturará</>}{" "}
            <strong>{fmtCLP(monto)}</strong> a <strong>{form.razonSocial}</strong> ({formatRut(form.rut)}). Se emite en el SII y no se puede deshacer.
          </p>
        )}
        {err && <p className="err">{err}</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={() => (confirmando ? setConfirmando(false) : onCerrar())} disabled={emitiendo}>
            {confirmando ? "Volver" : "Cancelar"}
          </Button>
          {confirmando ? (
            <Button variant="destructive" onClick={emitir} disabled={emitiendo}>
              {emitiendo ? "Emitiendo…" : reintento ? "Emitir factura" : "Emitir nota de crédito y factura"}
            </Button>
          ) : (
            <Button
              onClick={() => {
                const e = validar();
                setErr(e);
                if (!e) setConfirmando(true);
              }}
            >
              Continuar
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Pide el folio de la factura y, si se puede anular, abre la nota de crédito de Facturas.
function BuscarFacturaDialog({ facturas, onCerrar, onElegida }: { facturas: FacturaEmitida[]; onCerrar: () => void; onElegida: (f: FacturaEmitida) => void }) {
  const [folio, setFolio] = useState("");
  const [err, setErr] = useState("");
  const buscar = () => {
    const f = facturas.find((x) => x.folio === Number(folio));
    if (!f) return setErr(`No hay una factura N° ${folio} emitida desde la app`);
    if (f.notaCreditoFolio) return setErr(`La factura N° ${folio} ya está anulada por la nota de crédito N° ${f.notaCreditoFolio}`);
    if (f.notaCreditoFolio === 0) return setErr(`La factura N° ${folio} tiene una nota de crédito sin confirmar: revísela en SimpleFactura`);
    onElegida(f);
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onCerrar()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Anular factura</DialogTitle>
        </DialogHeader>
        <div className="field">
          <Label htmlFor="nc-folio-factura">Folio de la factura</Label>
          <input id="nc-folio-factura" inputMode="numeric" value={folio} autoFocus onChange={(e) => setFolio(e.target.value.replace(/\D/g, ""))} onKeyDown={(e) => e.key === "Enter" && buscar()} />
        </div>
        {err && <p className="err">{err}</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={onCerrar}>
            Cancelar
          </Button>
          <Button onClick={buscar} disabled={!folio}>
            Continuar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Fila =
  | { tipo: "cambio"; fecha: string; c: CambioBoletaFactura }
  | { tipo: "anulacion"; fecha: string; f: FacturaEmitida };

export default function NotasCreditoTab() {
  const { data, ui, aplicarLocal } = useApp();
  const [cambios, setCambios] = useState<CambioBoletaFactura[] | null>(null);
  const [errorCarga, setErrorCarga] = useState(false);
  const [dialogo, setDialogo] = useState<"cambio" | "buscar" | null>(null);
  const [anulando, setAnulando] = useState<FacturaEmitida | null>(null);
  const [reintentando, setReintentando] = useState<CambioBoletaFactura | null>(null);

  const puedeEmitir = (ui.perfilActual?.modulos || []).some((m) => MODULOS_NOTA_CREDITO.includes(m));
  const facturas = useMemo(() => facturasEmitidas(data.ventas, data.clientes), [data.ventas, data.clientes]);
  const razonSocialPorRut = useMemo(() => new Map(data.empresas.map((e) => [formatRut(e.rut), e.razonSocial])), [data.empresas]);

  useEffect(() => {
    let vigente = true;
    listarCambiosBoletaFactura()
      .catch(() => null)
      .then((r) => {
        if (!vigente) return;
        setErrorCarga(r === null);
        setCambios(r ?? []);
      });
    return () => {
      vigente = false;
    };
  }, []);

  const guardarCambio = (c: CambioBoletaFactura) => setCambios((prev) => [c, ...(prev || []).filter((x) => x.id !== c.id)]);

  const filas: Fila[] = [
    ...(cambios || []).map((c) => ({ tipo: "cambio" as const, fecha: c.creadoEn, c })),
    ...facturas.filter((f) => f.notaCreditoFolio !== undefined).map((f) => ({ tipo: "anulacion" as const, fecha: f.fecha, f })),
  ].sort((a, b) => b.fecha.localeCompare(a.fecha));

  const vacio = cambios === null ? "Cargando…" : errorCarga ? "No se pudieron cargar los cambios de boleta" : "Todavía no hay notas de crédito";

  return (
    <div>
      <div className="toolbar">
        <button className="btn" disabled={!puedeEmitir} onClick={() => setDialogo("cambio")}>
          Cambiar boleta a factura
        </button>
        <button className="btn ghost" disabled={!puedeEmitir} onClick={() => setDialogo("buscar")}>
          Anular factura
        </button>
        {!puedeEmitir && <span className="text-sm text-muted-foreground">Emitir notas de crédito requiere permiso de Cierre o Arqueo.</span>}
      </div>

      <div className="table-scroll">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Fecha</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead>Documento anulado</TableHead>
              <TableHead>RUT</TableHead>
              <TableHead className="max-w-[200px]">Razón Social</TableHead>
              <TableHead className="text-right">Monto</TableHead>
              <TableHead>Nota de crédito</TableHead>
              <TableHead>Factura nueva</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filas.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8}>
                  <div className="empty">{vacio}</div>
                </TableCell>
              </TableRow>
            ) : (
              filas.map((fila) =>
                fila.tipo === "cambio" ? (
                  <TableRow key={fila.c.id}>
                    <TableCell>{fmtFecha(fila.c.creadoEn)}</TableCell>
                    <TableCell>Boleta → Factura</TableCell>
                    <TableCell>
                      Boleta N° {fila.c.boletaFolio} <span className="text-muted-foreground">({fmtDia(fila.c.boletaFecha)})</span>
                    </TableCell>
                    <TableCell>{fila.c.rut}</TableCell>
                    <TableCell className="max-w-[200px] truncate" title={fila.c.razonSocial}>
                      {fila.c.razonSocial}
                    </TableCell>
                    <TableCell className="text-right font-medium">{fmtCLP(fila.c.monto)}</TableCell>
                    <TableCell>
                      <LinkPdf folio={fila.c.notaCreditoFolio} tipo={61} />
                    </TableCell>
                    <TableCell>
                      {fila.c.facturaFolio === undefined && fila.c.notaCreditoFolio && puedeEmitir ? (
                        <Button variant="ghost" size="sm" onClick={() => setReintentando(fila.c)}>
                          Emitir factura
                        </Button>
                      ) : (
                        <LinkPdf folio={fila.c.facturaFolio} tipo={33} />
                      )}
                    </TableCell>
                  </TableRow>
                ) : (
                  <TableRow key={`f${fila.f.folio}`}>
                    <TableCell>{fmtFecha(fila.f.fecha)}</TableCell>
                    <TableCell>Anula factura</TableCell>
                    <TableCell>
                      <LinkPdf folio={fila.f.folio} tipo={33} />
                    </TableCell>
                    <TableCell>{fila.f.rut || "-"}</TableCell>
                    <TableCell className="max-w-[200px] truncate">{razonSocialPorRut.get(fila.f.rut) || fila.f.razonSocial || "-"}</TableCell>
                    <TableCell className="text-right font-medium">{fmtCLP(fila.f.total)}</TableCell>
                    <TableCell>
                      <LinkPdf folio={fila.f.notaCreditoFolio} tipo={61} />
                    </TableCell>
                    <TableCell>-</TableCell>
                  </TableRow>
                )
              )
            )}
          </TableBody>
        </Table>
      </div>

      {dialogo === "cambio" && <CambioBoletaDialog onCerrar={() => setDialogo(null)} onHecho={guardarCambio} />}
      {reintentando && <CambioBoletaDialog reintento={reintentando} onCerrar={() => setReintentando(null)} onHecho={guardarCambio} />}
      {dialogo === "buscar" && (
        <BuscarFacturaDialog
          facturas={facturas}
          onCerrar={() => setDialogo(null)}
          onElegida={(f) => {
            setDialogo(null);
            setAnulando(f);
          }}
        />
      )}
      {anulando?.folio && (
        <NotaCreditoDialog
          factura={anulando}
          razonSocial={razonSocialPorRut.get(anulando.rut) || anulando.razonSocial}
          onCerrar={() => setAnulando(null)}
          onEmitida={(folio) => {
            const facturaFolio = anulando.folio!;
            aplicarLocal((actual) => ({ ventas: actual.ventas.map((v) => (v.facturaFolio === facturaFolio ? { ...v, notaCreditoFolio: folio } : v)) }));
            setAnulando(null);
          }}
        />
      )}
    </div>
  );
}
