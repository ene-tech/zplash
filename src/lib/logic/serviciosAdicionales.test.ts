import { describe, expect, it } from "vitest";
import type { AppData, Cita } from "@/types";
import { registrarServicioAdicional, type DatosServicioAdicional } from "./serviciosAdicionales";

const CITA_WEB: Cita = {
  id: "agw-1",
  servicioIds: ["chasis-grafitado"],
  patente: "ABCD12",
  nombre: "Ana Soto",
  telefono: "+56911112222",
  fechaHora: new Date("2026-12-21T10:00:00").toISOString(),
  duracionMinutos: 120,
  estado: "recibido",
  notas: "Agendada en la web sin pago · Toyota Yaris · tamaño S · se cobra en el local",
  origen: "publico",
  creadoPor: "Web",
  creadoEn: "2026-12-19T12:00:00.000Z",
};
const OTRA: Cita = { ...CITA_WEB, id: "c-otra", patente: "ZZZZ99" };

const datos = (citas: Cita[]) => ({ clientes: [], empresas: [], ventas: [], citas }) as unknown as AppData;
const registrar = (citas: Cita[], d: Partial<DatosServicioAdicional> = {}) => {
  const patch = registrarServicioAdicional(datos(citas), {
    existente: null,
    patente: "ABCD12",
    nombre: "ANA SOTO",
    telefono: "+56999998888",
    email: "ana@ejemplo.com",
    vehiculo: "Toyota Yaris",
    tipoDoc: "Boleta",
    razonSocial: "",
    rut: "",
    direccion: "",
    giro: "",
    notas: "",
    horaEntrega: "",
    fechaEntrega: "",
    lineas: [{ nombre: "Lavado de Chasis" }, { nombre: "Ducha Grafitada" }],
    serviciosSeleccionados: ["chasis-grafitado", "ducha-grafitada"],
    totalListado: 49980,
    metodoPago: "efectivo",
    estadoPago: "pagado",
    montoCobradoTotal: 49980,
    horaCita: "10:00",
    fechaCita: "2026-12-21",
    duracionCita: 150,
    creadoPor: "Pedro",
    ...d,
  });
  return { citas: patch.citas!, venta: patch.ventas![0], cliente: patch.clientes![0] };
};

describe("registrarServicioAdicional", () => {
  it("cobra una hora web sobre la misma cita, sin crear otra", () => {
    const { citas, venta, cliente } = registrar([OTRA, CITA_WEB], { citaWeb: CITA_WEB });
    expect(citas).toHaveLength(2);
    expect(citas).toContain(OTRA);
    expect(citas.find((c) => c.id === "agw-1")).toEqual({
      ...CITA_WEB,
      clienteId: cliente.id,
      servicioIds: ["chasis-grafitado", "ducha-grafitada"],
      duracionMinutos: 150,
      notas: "Agendada en la web · Toyota Yaris · tamaño S · cobrada en el local",
    });
    expect(venta).toMatchObject({ citaId: "agw-1", precio: 49980, creadoPor: "Pedro", esServicioAdicional: true });
  });

  it("sirve aunque el panel no conozca la reserva, y la mueve si cambió la hora", () => {
    const { citas } = registrar([OTRA], { citaWeb: CITA_WEB, horaCita: "15:30", estadoPago: "abono50", notas: "Deja las llaves" });
    expect(citas).toHaveLength(2);
    expect(citas[0]).toMatchObject({
      id: "agw-1",
      fechaHora: new Date("2026-12-21T15:30:00").toISOString(),
      notas: "Agendada en la web · Toyota Yaris · tamaño S · con abono en el local · Deja las llaves",
    });
  });

  it("sin hora web crea una cita interna, como siempre", () => {
    const { citas, venta } = registrar([OTRA]);
    expect(citas[0]).toMatchObject({ id: venta.citaId, estado: "agendado", origen: "interno", creadoPor: "Pedro", telefono: "+56999998888" });
    expect(citas[0].notas).toBeUndefined();
    expect(citas[0].id).not.toBe("agw-1");
  });
});
