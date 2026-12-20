import { describe, expect, it } from "vitest";
import { beneficiosDeLaCuenta } from "./beneficiosCuenta";
import type { OfertaPlan } from "./ofertasPlan";

const VENCE = "2027-01-11T02:59:59.000Z"; // 10-01-2027 23:59:59 en Chile
const contratacion = { primerCobro: 16990, mensual: 19990, primerCobroX3: 11990, mensualX3: 14990, lavadoUnico: 6990, packs: [] };
const armar = (x: Partial<Parameters<typeof beneficiosDeLaCuenta>[0]>) =>
  beneficiosDeLaCuenta({ patentes: ["ABCD12"], descuentos: {}, ofertas: {}, ticketsReactivacion: {}, cupones: [], ...x });
const desc = { codigo: "VUELVE1", beneficio: "$3.000 de descuento", fechaCaducidad: VENCE };
const vale = { codigo: "T1", estado: "Disponible", tipo: "vale" as const, beneficio: "Lavado gratis", fechaCaducidad: VENCE, patente: null, loteId: null, anunciable: true };

describe("beneficiosDeLaCuenta", () => {
  it("sin nada disponible queda vacío, aunque haya precios normales de contratación", () => {
    expect(armar({ ofertas: { ABCD12: { contratacion } } })).toEqual([]);
  });

  it("el descuento de la patente dice Full Túnel, hasta cuándo, y lleva a Comprar", () => {
    const [b] = armar({ descuentos: { ABCD12: desc }, ofertas: { ABCD12: { contratacion } } });
    expect(b).toMatchObject({ valor: "$3.000", titulo: "de descuento en el Lavado Full Túnel", destino: "comprar", patente: "ABCD12" });
    expect(b.pie).toMatch(/válido hasta el 10.01.2027 \(incluido\)$/);
  });

  it("con el plan al día el descuento se usa en el local, y el que es solo web no se anuncia", () => {
    expect(armar({ descuentos: { ABCD12: desc } })[0].destino).toBeUndefined();
    expect(armar({ descuentos: { ABCD12: { ...desc, soloWeb: true } } })).toEqual([]);
  });

  it("el del primer mes del X3 no se anuncia como descuento del lavado", () => {
    const d = { ABCD12: { ...desc, soloPlanX3: true } };
    expect(armar({ descuentos: d, ofertas: { ABCD12: { contratacion } } })[0].titulo).toBe("de descuento en tu primer mes del Plan X3");
    expect(armar({ descuentos: d })).toEqual([]);
  });

  it("el ticket del descuento dice en qué precios ya viene restado", () => {
    const con = (o: OfertaPlan | undefined, d = {}) => armar({ descuentos: { ABCD12: { ...desc, ...d } }, ofertas: { ABCD12: o } })[0].descuento;
    expect(con({ contratacion })).toMatchObject({ para: "Lavado Full Túnel", enCompra: "Ya restado en los planes y el lavado único", hasta: VENCE });
    expect(con({ contratacion }, { soloPlanX3: true })).toMatchObject({ para: "Primer mes del Plan X3", enCompra: "Ya restado en el Plan X3 de abajo" });
    expect(con({ pagoVencido: { precio: 16990, diasVencido: 40, visitas: 1 } })?.enCompra).toBe("Ya restado en el precio de abajo");
    expect(con(undefined)).toMatchObject({ uso: "En el local con tu patente", enCompra: undefined });
  });

  it("la promoción avisa que su precio ya trae el descuento restado", () => {
    const ofertas: Record<string, OfertaPlan> = { ABCD12: { reactivacion: { precio: 11990, pNormal: 19990, diasVencido: 5, visitas: 2 } } };
    expect(armar({ ofertas })[0].pie).toBe("Precio solo por ese mes");
    expect(armar({ ofertas, descuentos: { ABCD12: desc } })[1].pie).toContain("con tu descuento incluido");
  });

  it("una renovación sin ahorro o un plan vencido sin regalo no son promoción", () => {
    expect(armar({ ofertas: { ABCD12: { renovacionAnticipada: { pNormal: 19990, pPromo: 19990, ahorro: 0, tramoVigente: true } } } })).toEqual([]);
    const ofertas = { ABCD12: { pagoVencido: { precio: 19990, diasVencido: 40, visitas: 1 } } };
    expect(armar({ ofertas })).toEqual([]);
    expect(armar({ ofertas, ticketsReactivacion: { ABCD12: true } })[0].titulo).toBe("lavado Full Túnel gratis al pagar tu plan");
  });

  it("el upgrade va con el número grande y lo que cuesta sumar", () => {
    const [b] = armar({ ofertas: { ABCD12: { upgradePack: { precio: 9990, tickets: 3, vence: VENCE } } } });
    expect(b).toMatchObject({ valor: "3x", titulo: "Sumar 3 lavados Full Túnel", suma: 9990, destino: "comprar" });
  });

  it("junta los lavados sin usar en una línea y no repite el descuento ya anunciado", () => {
    const r = armar({
      descuentos: { ABCD12: desc },
      cupones: [
        vale,
        { ...vale, codigo: "T2" },
        { ...vale, codigo: "T3", estado: "Usado" },
        { ...vale, codigo: "P1", loteId: "pack-1" },
        { ...vale, codigo: "LUNES", anunciable: false },
        { ...vale, codigo: "DEVOL", tipo: "descuento", beneficio: "$25.000 de descuento", anunciable: false },
        { ...vale, codigo: "VUELVE1", tipo: "descuento", beneficio: "$3.000 de descuento", patente: "ABCD12" },
        { ...vale, codigo: "ABIERTO1", tipo: "descuento", beneficio: "10% de descuento" },
      ],
    });
    expect(r.map((b) => [b.valor, b.destino])).toEqual([["$3.000", undefined], ["10%", "tickets"], ["2", "tickets"]]);
  });

  it("un descuento para varias patentes de la cuenta se anuncia una sola vez", () => {
    expect(armar({ patentes: ["ABCD12", "EFGH34"], descuentos: { ABCD12: desc, EFGH34: desc } })).toHaveLength(1);
  });

  it("no anuncia en otra parte el descuento que no se puede usar hoy", () => {
    const cupones = [{ ...vale, codigo: "VUELVE1", tipo: "descuento" as const, patente: "ABCD12" }];
    expect(armar({ descuentos: { ABCD12: { ...desc, soloWeb: true } }, cupones })).toEqual([]);
  });
});
