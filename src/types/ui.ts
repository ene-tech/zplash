import type { CorreoDetalle } from "./buzon";
import type { Cliente } from "./clientes";
import type { Empresa } from "./empresas";
import type { Insumo, Producto, Proveedor } from "./inventario";
import type { Maquinaria } from "./mantencion";
import type { PagoInfo, Venta } from "./ventas";
import type { PerfilPublico } from "./perfiles";

export type PlanStatusCls = "ok" | "warn" | "bad";

export interface PlanStatus {
  label: string;
  cls: PlanStatusCls;
  diasRestantes?: number;
}

export type OperResult =
  | { found: true; cliente: Cliente }
  | { found: false; plate: string }
  | null;

export type ModalState =
  // onGuardado: el POS lo usa para dejar seleccionado al cliente recién
  // registrado sin salir de la pantalla de cobro.
  // sinPlan: el alta viene del POS de la tienda, donde un plan no se puede
  // contratar porque no hay cobro de plan en ese flujo.
  | {
      type: "client";
      data: Cliente | null;
      contexto?: "operador" | "admin";
      patenteInicial?: string;
      telefonoInicial?: string;
      sinPlan?: boolean;
      // Alta de comprador sin auto (POS de la tienda): la patente es opcional.
      permitirSinPatente?: boolean;
      onGuardado?: (cliente: Cliente) => void;
    }
  | { type: "confirm"; mensaje: string; onConfirm: () => void; confirmLabel?: string; danger?: boolean }
  | { type: "perfil"; data: PerfilPublico | null }
  | { type: "bulk" }
  // cliente: si viene, el modal también pregunta boleta o factura (es una
  // venta, no el cobro de un saldo).
  | {
      type: "pago";
      monto: number;
      descripcion: string;
      onConfirm: (pago: PagoInfo) => void;
      cliente?: Cliente;
      // Ofrece "Tarjeta (terminal)" (POS Integrado Transbank). Hoy solo el
      // POS de la tienda: el mesón del lavado sigue con el voucher a mano.
      terminal?: boolean;
      // El cobro solo marca pagado un movimiento ya existente (cuentas por
      // cobrar), así que no lo frena una caja cerrada (ver PagoModal).
      sinVenta?: boolean;
      // Se pregunta al servidor al abrir: si devuelve un texto, se muestra y no
      // deja cobrar (ver cobrarUpgradePack).
      revisarAntes?: () => Promise<string | null>;
    }
  | { type: "clienteInfo"; data: Cliente }
  // onGuardada: el POS la usa para dejar seleccionada la empresa que se
  // acaba de crear sin salir de la pantalla de cobro.
  | { type: "empresa"; data: Empresa | null; onGuardada?: (empresa: Empresa) => void }
  | { type: "producto"; data: Producto | null }
  | { type: "proveedor"; data: Proveedor | null }
  | { type: "insumo"; data: Insumo | null }
  | { type: "traspasoInventario"; productoId?: string }
  | { type: "servicioAdicional"; data: Venta }
  | { type: "maquinariaFicha"; data: Maquinaria }
  | { type: "empresaFicha"; data: Empresa }
  | { type: "correoRedactar"; original?: CorreoDetalle }
  | null;

export interface UIState {
  view: "login" | "hub" | "operador" | "pos" | "admin" | "servicios" | "contabilidad" | "web_settings" | "inventario" | "fabricacion" | "mantencion" | "estanques" | "mensajes" | "correo" | "funcionario" | "equipo" | "operadores_turno" | "libro";
  operResult: OperResult;
  adminTab: string;
  contabilidadTab: string;
  webSettingsTab: string;
  inventarioTab: string;
  mantencionTab: string;
  funcionarioTab: string;
  equipoTab: string;
  search: string;
  modal: ModalState;
  loginErr: string;
  cierreDesde: string | null;
  cierreHasta: string | null;
  statsDesde: string | null;
  statsHasta: string | null;
  ingresosDesde: string | null;
  ingresosHasta: string | null;
  facturaSearch: string;
  // Conversación de WhatsApp a abrir al entrar a Mensajes. La usa el embudo
  // (Recorrido del cliente) para caer directo en el chat de un prospecto en
  // vez de dejar al operador buscándolo entre cientos de hilos.
  conversacionWhatsappSeleccionada: string | null;
  loginMode: "select" | "pin" | null;
  perfilSeleccionadoId: string | null;
  perfilActual: PerfilPublico | null;
  clientesFiltroEstado: string;
  clientesFiltroOrigen: string;
  clientesFiltroSuscripcion: string;
  clientesFiltroPlan: string;
  clientesPasadasDesde: string;
  clientesPasadasHasta: string;
  clientesFiltroCategoria: string;
  clientesOrden: string;
}
