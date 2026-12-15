import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/mailing/proveedor", () => ({ enviarCorreoTransaccional: vi.fn() }));

import { htmlCompraTickets, type TicketCorreo } from "./correoCompraTickets";

const ticket = (n: number, extra: Partial<TicketCorreo> = {}): TicketCorreo => ({
  codigo: `COD${n}AB`,
  numeroLote: n,
  totalLote: 3,
  valor: 5990,
  fechaCaducidad: "2027-01-30T02:59:59.999Z",
  patentesAutorizadas: null,
  ...extra,
});

describe("htmlCompraTickets", () => {
  it("lista cada ticket con su código, N°, valor y vigencia, en orden", () => {
    const html = htmlCompraTickets({ nombreLote: "Flota Mayo", total: 17970, tipoDocumento: "Boleta", tickets: [ticket(3), ticket(1), ticket(2)] });
    expect(html).toContain("3 tickets");
    expect(html).toContain("Flota Mayo");
    expect(html.indexOf("COD1AB")).toBeLessThan(html.indexOf("COD2AB"));
    expect(html.indexOf("COD2AB")).toBeLessThan(html.indexOf("COD3AB"));
    expect(html).toContain("1/3");
    expect(html).toContain("29-01-2027");
    expect(html).toContain("Cualquier patente");
    expect(html).toContain("da en caja el código");
  });

  it("muestra las patentes autorizadas y explica el canje por patente", () => {
    const html = htmlCompraTickets({
      nombreLote: "Flota",
      total: 5990,
      tipoDocumento: "Factura",
      razonSocial: "Rentacar <SpA>",
      tickets: [ticket(1, { totalLote: 1, patentesAutorizadas: ["ABCD12", "XY1234"] })],
    });
    expect(html).toContain("ABCD12, XY1234");
    expect(html).toContain("leemos la patente");
    expect(html).toContain("Rentacar &lt;SpA&gt;");
    expect(html).toContain("1 ticket</strong>");
  });
});
