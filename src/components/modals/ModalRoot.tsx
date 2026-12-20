"use client";

import dynamic from "next/dynamic";
import { useAppUi } from "@/context/AppContext";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
// Los que se abren en medio de un cobro (mesón y tienda) van siempre
// cargados: si se cortara la señal justo al abrirlos, no se podría cobrar.
import ClientModal from "@/components/modals/ClientModal";
import ConfirmModal from "@/components/modals/ConfirmModal";
import EmpresaModal from "@/components/modals/EmpresaModal";
import PagoModal from "@/components/modals/PagoModal";
import ServicioAdicionalModal from "@/components/modals/ServicioAdicionalModal";

// El resto baja recién al abrirlo: juntos (con el editor de correos adentro)
// pesaban varias veces lo que pesa la pantalla del operador, y se bajaban
// hasta en el login.
//
// Si la descarga falla (señal, o una pestaña abierta desde antes de un
// deploy) se muestra el aviso: sin esto se caía el panel completo.
const sinDescargar = (error: unknown): never => {
  console.error("No se pudo descargar una ventana del panel", error);
  return { default: ModalSinDescargar } as never;
};

function ModalSinDescargar() {
  const { patchUi } = useAppUi();
  const cerrar = () => patchUi({ modal: null });
  return (
    <Dialog open onOpenChange={(open) => !open && cerrar()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>No se pudo abrir</DialogTitle>
          <DialogDescription>
            Se cortó la conexión o hay una versión nueva del panel. Termina lo que estás haciendo y recarga la página.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button onClick={cerrar}>Entendido</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const PerfilModal = dynamic(() => import("@/components/modals/PerfilModal").catch(sinDescargar));
const BulkModal = dynamic(() => import("@/components/modals/BulkModal").catch(sinDescargar));
const ClienteInfoModal = dynamic(() => import("@/components/modals/ClienteInfoModal").catch(sinDescargar));
const EmpresaFichaModal = dynamic(() => import("@/components/modals/EmpresaFichaModal").catch(sinDescargar));
const ProductoModal = dynamic(() => import("@/components/modals/ProductoModal").catch(sinDescargar));
const ProveedorModal = dynamic(() => import("@/components/modals/ProveedorModal").catch(sinDescargar));
const InsumoModal = dynamic(() => import("@/components/modals/InsumoModal").catch(sinDescargar));
const TraspasoModal = dynamic(() => import("@/components/modals/TraspasoModal").catch(sinDescargar));
const MaquinariaFichaModal = dynamic(() => import("@/components/modals/MaquinariaFichaModal").catch(sinDescargar));
const CorreoRedactarModal = dynamic(() => import("@/components/modals/CorreoRedactarModal").catch(sinDescargar));

export default function ModalRoot() {
  const { ui } = useAppUi();
  const m = ui.modal;
  if (!m) return null;

  if (m.type === "servicioAdicional") return <ServicioAdicionalModal data={m.data} />;
  if (m.type === "confirm") {
    return <ConfirmModal mensaje={m.mensaje} onConfirm={m.onConfirm} confirmLabel={m.confirmLabel} danger={m.danger} />;
  }
  if (m.type === "client")
    return (
      <ClientModal
        data={m.data}
        contexto={m.contexto}
        patenteInicial={m.patenteInicial}
        telefonoInicial={m.telefonoInicial}
        sinPlan={m.sinPlan}
        permitirSinPatente={m.permitirSinPatente}
        onGuardado={m.onGuardado}
      />
    );
  if (m.type === "perfil") return <PerfilModal data={m.data} />;
  if (m.type === "bulk") return <BulkModal />;
  if (m.type === "pago") return <PagoModal monto={m.monto} descripcion={m.descripcion} onConfirm={m.onConfirm} cliente={m.cliente} terminal={m.terminal} sinVenta={m.sinVenta} revisarAntes={m.revisarAntes} />;
  // key: al pasar de una ficha a otra ("Ver ficha" de otra patente) se arma de
  // cero; sin ella quedaban el cobro automático y los diálogos de la anterior.
  if (m.type === "clienteInfo") return <ClienteInfoModal key={m.data.id} data={m.data} />;
  if (m.type === "empresa") return <EmpresaModal data={m.data} onGuardada={m.onGuardada} />;
  if (m.type === "producto") return <ProductoModal data={m.data} />;
  if (m.type === "proveedor") return <ProveedorModal data={m.data} />;
  if (m.type === "insumo") return <InsumoModal data={m.data} />;
  if (m.type === "traspasoInventario") return <TraspasoModal productoId={m.productoId} />;
  if (m.type === "empresaFicha") return <EmpresaFichaModal data={m.data} />;
  if (m.type === "maquinariaFicha") return <MaquinariaFichaModal data={m.data} />;
  if (m.type === "correoRedactar") return <CorreoRedactarModal original={m.original} />;
  return null;
}
