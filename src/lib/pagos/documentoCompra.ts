import { formatRut, isValidEmail, isValidRut } from "@/lib/helpers";

export interface DocumentoPedido {
  tipoDocumento?: string;
  razonSocial?: string;
  rut?: string;
  direccion?: string;
  giro?: string;
  email?: string;
}

export interface DatosDocumento {
  tipoDocumento: string | null;
  razonSocial: string | null;
  rut: string | null;
  direccion: string | null;
  giro: string | null;
  email: string | null;
}

const SIN_DOCUMENTO: DatosDocumento = { tipoDocumento: null, razonSocial: null, rut: null, direccion: null, giro: null, email: null };

// Boleta/Factura son opcionales (compatibilidad con llamadores que no los
// mandan, ej. el flujo de plan vía ResultadoBusqueda): si viene "Factura" se
// exigen los datos de la empresa, mismo criterio que ya usa
// /api/pagos/webpay/crear-empresa para Pack Empresa.
export function resolverDocumento(item: DocumentoPedido): { doc: DatosDocumento; error?: string } {
  if (item.tipoDocumento !== "Factura") {
    return item.tipoDocumento === "Boleta" ? { doc: { ...SIN_DOCUMENTO, tipoDocumento: "Boleta" } } : { doc: SIN_DOCUMENTO };
  }
  const razonSocial = (item.razonSocial || "").trim();
  const rutCrudo = (item.rut || "").trim();
  const direccion = (item.direccion || "").trim();
  const giro = (item.giro || "").trim();
  const email = (item.email || "").trim().toLowerCase();
  if (!razonSocial || !rutCrudo || !direccion || !giro || !email) {
    return { doc: SIN_DOCUMENTO, error: "Completa Razón Social, RUT, Giro, Dirección y Correo para la factura" };
  }
  if (!isValidRut(rutCrudo)) {
    return { doc: SIN_DOCUMENTO, error: "RUT inválido" };
  }
  if (!isValidEmail(email)) {
    return { doc: SIN_DOCUMENTO, error: "Correo inválido para la factura" };
  }
  return { doc: { tipoDocumento: "Factura", razonSocial, rut: formatRut(rutCrudo), direccion, giro, email } };
}
