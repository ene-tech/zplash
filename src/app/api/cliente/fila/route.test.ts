import { beforeEach, describe, expect, it, vi } from "vitest";

// La puerta de las cámaras del local: quién puede ver las fotos, cuándo y de
// qué cámara. El bucket es uno de mentira, compartido con la ruta que sube.
const bucket = new Map<string, string>();
vi.mock("@/lib/supabaseAdmin", () => ({
  getSupabaseAdmin: () => ({
    storage: {
      from: () => ({
        upload: async (ruta: string) => (bucket.set(ruta, new Date().toISOString()), { error: null }),
        list: async () => ({ data: [...bucket].map(([name, updated_at]) => ({ name, updated_at })) }),
        createSignedUrl: async (ruta: string) => ({ data: { signedUrl: `https://fotos/${ruta}` }, error: null }),
      }),
    },
  }),
}));

let sesion: { clienteIds: string[] } | null;
vi.mock("@/lib/auth/clienteSession", () => ({ leerSesionCliente: async () => sesion }));

let suscripciones: { id: string }[];
vi.mock("@/db", () => ({
  getDb: () => ({ select: () => ({ from: () => ({ where: () => ({ limit: async () => suscripciones }) }) }) }),
}));

vi.mock("@/lib/dataAccess/config", () => ({
  getConfig: async () => ({
    horarioOperadorSemanaInicio: "08:25",
    horarioOperadorSemanaFin: "20:15",
    horarioOperadorFindeInicio: "09:55",
    horarioOperadorFindeFin: "19:15",
    festivos: [],
  }),
}));

import { NextRequest } from "next/server";
import { POST as subir } from "@/app/api/camara/fila/route";
import { GET } from "./route";

const jpeg = new Uint8Array(2000);
jpeg.set([0xff, 0xd8]);
const mandar = (query = "", secreto = "s3") =>
  subir(new NextRequest(`https://zplash.cl/api/camara/fila${query}`, { method: "POST", body: jpeg, headers: { "x-camara-secret": secreto } }));
const ver = async () => {
  const res = await GET();
  return { status: res.status, fotos: (await res.json()).fotos };
};

describe("fila en vivo", () => {
  beforeEach(() => {
    vi.stubEnv("CAMARA_FILA_SECRET", "s3");
    vi.useFakeTimers({ now: new Date("2026-12-16T15:00:00Z"), toFake: ["Date"] }); // miércoles 12:00 en Chile
    bucket.clear();
    sesion = { clienteIds: ["c1"] };
    suscripciones = [{ id: "p1" }];
  });

  it("entrega la foto de cada cámara", async () => {
    expect((await mandar()).status).toBe(200);
    expect((await mandar("?camara=2")).status).toBe(200);
    expect(await ver()).toEqual({
      status: 200,
      fotos: [
        { camara: 1, url: "https://fotos/actual.jpg" },
        { camara: 2, url: "https://fotos/actual-2.jpg" },
      ],
    });
  });

  it("sin sesión o sin los avisos activados no hay fotos", async () => {
    await mandar();
    suscripciones = [];
    expect(await ver()).toEqual({ status: 403, fotos: undefined });
    sesion = null;
    expect(await ver()).toEqual({ status: 401, fotos: undefined });
  });

  it("fuera del horario del local la lista va vacía", async () => {
    vi.setSystemTime(new Date("2026-12-17T01:00:00Z")); // 22:00 en Chile
    await mandar();
    expect(await ver()).toEqual({ status: 200, fotos: [] });
  });

  it("cierra a la hora publicada, no a la del mesón", async () => {
    vi.setSystemTime(new Date("2026-12-16T22:59:00Z")); // 19:59
    await mandar();
    expect((await ver()).fotos).toHaveLength(1);
    vi.setSystemTime(new Date("2026-12-16T23:02:00Z")); // 20:02, el mesón sigue hasta 20:15
    await mandar();
    expect((await ver()).fotos).toEqual([]);
  });

  it("deja fuera la cámara que dejó de mandar", async () => {
    await mandar();
    vi.setSystemTime(Date.now() + 3 * 60_000);
    await mandar("?camara=2");
    expect((await ver()).fotos.map((f: { camara: number }) => f.camara)).toEqual([2]);
  });

  it("no acepta otra cámara ni otro secreto", async () => {
    expect((await mandar("?camara=3")).status).toBe(400);
    expect((await mandar("", "malo")).status).toBe(401);
    expect(bucket.size).toBe(0);
  });
});
