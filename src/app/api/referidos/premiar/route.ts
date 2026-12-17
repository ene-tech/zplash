import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq, gt, like } from "drizzle-orm";
import { getDb } from "@/db";
import { cupones } from "@/db/schema";
import { rechazoSiNoEsCron } from "@/lib/cron";
import { buscarClientePorPatente, cuponToRow, getConfig } from "@/lib/dataAccess";
import { consumirCupon } from "@/lib/pagos";
import { finDelDiaSantiago, fmtCaducidad, fmtCLP, generarCodigoCupon, uid } from "@/lib/helpers";
import { envolverCorreoBase } from "@/lib/mailing/plantillaBase";
import { enviarCorreoTransaccional } from "@/lib/mailing/proveedor";
import { acumularPremio, premiosPendientes } from "@/lib/referidos";
import { enviarSms } from "@/lib/sms/enviar";
import type { Cupon } from "@/types";

export const runtime = "nodejs";

// Disparado por el cron de Vercel (vercel.json). Premia a quien invitó cuando
// el amigo ya usó su cupón de referido — ver @/lib/referidos. Corre una vez al
// día: el premio no necesita llegar al minuto, y un solo lugar que mira
// `usado` cubre los cuatro caminos que cobran un descuento (mesón y web) sin
// tocar ninguno.
export async function GET(request: NextRequest) {
  const rechazo = rechazoSiNoEsCron(request);
  if (rechazo) return rechazo;

  const db = getDb();
  const [usados, premios, existentes, config] = await Promise.all([
    db
      .select({ codigo: cupones.codigo, nombreLote: cupones.nombreLote, patenteUso: cupones.patenteUso })
      .from(cupones)
      .where(and(like(cupones.nombreLote, "Referido - %"), eq(cupones.usado, true))),
    db.select({ nombreLote: cupones.nombreLote }).from(cupones).where(like(cupones.nombreLote, "Premio referido - %")),
    db.select({ codigo: cupones.codigo }).from(cupones),
    getConfig(),
  ]);

  const codigos = new Set(existentes.map((r) => r.codigo));
  const pendientes = premiosPendientes(usados, new Set(premios.map((p) => p.nombreLote)));
  let emitidos = 0;

  for (const p of pendientes) {
    const referidor = await buscarClientePorPatente(p.patenteReferidor);
    const email = referidor?.email?.trim().toLowerCase() || undefined;
    const ahora = new Date();
    const codigo = generarCodigoCupon(codigos);
    codigos.add(codigo);
    // Los premios sin usar de esta patente se suman al nuevo (ver
    // acumularPremio) y quedan usados con operadorUso "acumulado-en-CODIGO".
    // Siguen existiendo, así que su nombreLote sigue marcando "ya premiado".
    // Todo en una transacción: si algo falla no se quema ninguno y mañana se
    // reintenta.
    // ponytail: si el mesón tiene la ficha abierta con un premio viejo y lo
    // cobra justo después del cron, ese $2.000 se descuenta dos veces. Ventana
    // de segundos a mediodía; si pasa, quemar con WHERE usado = false en el
    // commit del mesón.
    const premio = await db
      .transaction(async (tx) => {
        const previos = await tx
          .select({ codigo: cupones.codigo, valor: cupones.valor })
          .from(cupones)
          .where(
            and(
              like(cupones.nombreLote, "Premio referido - %"),
              eq(cupones.patenteAsignada, p.patenteReferidor),
              eq(cupones.usado, false),
              gt(cupones.fechaCaducidad, ahora.toISOString())
            )
          )
          .orderBy(asc(cupones.fechaCaducidad));
        const { valor, absorbidos } = acumularPremio(config.descuentoReferidoValor, previos);
        for (const c of absorbidos) {
          if (!(await consumirCupon(c, p.patenteReferidor, `acumulado-en-${codigo}`, tx))) {
            throw new Error(`El premio ${c} se usó mientras se acumulaba`);
          }
        }
        const nuevo: Cupon = {
          id: uid(),
          codigo,
          nombreLote: p.nombreLote,
          valor,
          numeroLote: 1,
          totalLote: 1,
          fechaCaducidad: finDelDiaSantiago(new Date(ahora.getTime() + config.descuentoReferidoDiasValidez * 86400000)),
          usado: false,
          creadoEn: ahora.toISOString(),
          creadoPor: "referidos-cron",
          tipo: "descuento",
          patenteAsignada: p.patenteReferidor,
          // Con el correo queda listado en "Mis tickets y cupones" de Mi Cuenta.
          email,
        };
        await tx.insert(cupones).values(cuponToRow(nuevo));
        return nuevo;
      })
      .catch((error) => {
        console.error("No se pudo emitir el premio de referido", p, error);
        return null;
      });
    if (!premio) continue;
    emitidos++;

    // El aviso va por SMS (desde oct-2026 no se inician conversaciones por
    // WhatsApp) y por correo solo si no salió el SMS. Si los dos fallan el
    // premio igual existe y se aplica solo al leer la patente.
    // sinComunicacionAuto: mismo opt-out que las reglas (ver ejecutarAccionRegla).
    let avisadoPorSms = false;
    if (referidor?.telefono && !referidor.sinComunicacionAuto) {
      const envio = await enviarSms({
        telefono: referidor.telefono,
        texto: `ZPlash: tu amigo uso tu codigo. Ganaste ${fmtCLP(premio.valor)} de descuento en la patente ${p.patenteReferidor}, valido hasta el ${fmtCaducidad(premio.fechaCaducidad)} (incluido). Se aplica automaticamente en tu proximo pago.`,
        campana: "premio-referido",
        clienteId: referidor.id,
        enviadoPor: "referidos-cron",
      });
      avisadoPorSms = envio.ok;
    }
    if (email && !avisadoPorSms && !referidor?.sinComunicacionAuto) {
      await enviarCorreoTransaccional({
        to: email,
        subject: `Ganaste ${fmtCLP(premio.valor)} de descuento en ZPlash`,
        html: envolverCorreoBase(
          "¡Gracias por recomendarnos!\n\n" +
            "Tu amigo ya usó el descuento que le regalaste, así que te dejamos **{{monto}}** de descuento en la patente {{patente}}.\n\n" +
            "Se aplica solo en tu próximo pago, en el local o por la web.\n\n" +
            "Código de respaldo: **{{codigo}}** — válido hasta el {{fecha}} (incluido).",
          {
            monto: fmtCLP(premio.valor),
            patente: p.patenteReferidor,
            codigo,
            fecha: fmtCaducidad(premio.fechaCaducidad),
          }
        ),
      });
    }
  }

  return NextResponse.json({ ok: true, pendientes: pendientes.length, emitidos });
}
