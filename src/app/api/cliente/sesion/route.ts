import { NextResponse } from "next/server";
import { leerSesionCliente } from "@/lib/auth/clienteSession";
import { getClientesByIds } from "@/lib/dataAccess/clientes";
import { esNombreVacio, planStatus, requiereValidacionX5 } from "@/lib/helpers";
import type { SesionCliente } from "@/lib/sesionCliente";

export const runtime = "nodejs";

export async function GET() {
  const sesion = await leerSesionCliente();
  if (!sesion) {
    return NextResponse.json({ ok: false, error: "Sin sesión" }, { status: 401 });
  }

  const clientesEncontrados = await getClientesByIds(sesion.clienteIds);
  const respuesta: SesionCliente = {
    email: sesion.email,
    telefono: clientesEncontrados.find((c) => c.telefono)?.telefono || null,
    nombre: clientesEncontrados.find((c) => !esNombreVacio(c.nombre))?.nombre || null,
    vehiculos: clientesEncontrados.map((c) => {
      const estado = planStatus(c);
      return {
        patente: c.patente,
        alias: c.alias || null,
        plan: c.plan || "Sin plan",
        estado: { label: estado.label, cls: estado.cls },
        vencimiento: c.vencimiento || null,
        patentePendiente: c.patentePendiente || null,
        patentePendienteDesde: c.patentePendienteDesde || null,
        requiereValidacionX5: requiereValidacionX5(c),
        // Datos de facturación vigentes (ver DatosFacturacion en @/types):
        // los usa DatosFacturacionSection para mostrar/editar la empresa
        // inscrita para Factura en vez de Boleta.
        tipoDocumento: c.tipoDocumento,
        razonSocial: c.razonSocial,
        rut: c.rut,
        direccion: c.direccion,
        giro: c.giro,
      };
    }),
  };
  return NextResponse.json(respuesta);
}
