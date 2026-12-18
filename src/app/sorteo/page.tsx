import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import ClienteHeader from "@/components/cliente/ClienteHeader";
import RegistroSorteo from "@/components/cliente/RegistroSorteo";
import { fmtCLP } from "@/lib/helpers";
import { SORTEO_CIERRE_TEXTO, SORTEO_CUPON_DIAS, SORTEO_CUPON_VALOR, SORTEO_DIAS_CANJE_TEXTO, SORTEO_FECHA_TEXTO, SORTEO_PREMIO, sorteoAbierto } from "@/lib/sorteo/config";

// Landing de la campaña de Meta del sorteo (dic-2026 → 25-ene-2027). La
// inscripción la hace @/lib/sorteo/registro; esta página solo cuenta de qué
// se trata y muestra el formulario.
export const metadata: Metadata = {
  title: `Sorteo de ${SORTEO_PREMIO} | ZPlash`,
  description: `Inscríbete gratis en el sorteo de ${SORTEO_PREMIO} de ZPlash Temuco. Sorteamos el ${SORTEO_FECHA_TEXTO}.`,
};
export const dynamic = "force-dynamic";

export default async function SorteoPage() {
  const abierto = sorteoAbierto();

  return (
    <div id="app">
      <ClienteHeader titulo="Sorteo" />
      <div className="content link-sms sorteo">
        <div className="sorteo-foto">
          <Image src="/tunel/espuma-volvo.jpg" alt="Auto pasando por el túnel de lavado de ZPlash" fill sizes="440px" priority />
        </div>
        <h2>Sorteamos {SORTEO_PREMIO}</h2>
        <p className="hint">
          Inscríbete gratis, sin compra. Sorteamos el <strong>{SORTEO_FECHA_TEXTO}</strong>.
        </p>
        <ul className="sorteo-puntos">
          <li>Deja tu nombre, correo, celular y patente, y confirma con el código que te llega al correo.</li>
          <li>
            ¿Primera vez en ZPlash? Al inscribirte te quedan al tiro <strong>{fmtCLP(SORTEO_CUPON_VALOR)} de descuento</strong> para tu
            primer Lavado Full Túnel, guardados en tu patente (válido {SORTEO_CUPON_DIAS} días).
          </li>
          <li>¿Ya eres cliente? Participas igual y aprovechas de dejar tus datos al día.</li>
        </ul>

        {abierto ? (
          <RegistroSorteo />
        ) : (
          <p className="hint">Las inscripciones cerraron el {SORTEO_CIERRE_TEXTO}. ¡Gracias por participar!</p>
        )}

        <p className="link-sms-local">
          Una participación por patente y por persona. Inscripciones hasta el {SORTEO_CIERRE_TEXTO}. Los lavados ganados se usan{" "}
          {SORTEO_DIAS_CANJE_TEXTO}.{" "}
          <Link href="/sorteo/bases">Bases del sorteo</Link>
        </p>
      </div>
    </div>
  );
}
