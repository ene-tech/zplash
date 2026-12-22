import type { Metadata } from "next";
import Link from "next/link";
import ClienteHeader from "@/components/cliente/ClienteHeader";
import { fmtCLP } from "@/lib/helpers";
import {
  SORTEO_CIERRE_TEXTO,
  SORTEO_CUPON_DIAS,
  SORTEO_CUPON_VALOR,
  SORTEO_DIAS_CANJE_TEXTO,
  SORTEO_FECHA_TEXTO,
  SORTEO_GANADORES,
  SORTEO_LAVADOS_POR_GANADOR,
  SORTEO_PREMIO,
  SORTEO_PREMIO_VALIDO_HASTA_TEXTO,
} from "@/lib/sorteo/config";

// Bases del sorteo. Las exige la ley del consumidor para una promoción y la
// política de promociones de Meta (el aviso de que Meta no participa).
export const metadata: Metadata = { title: `Bases del sorteo de ${SORTEO_PREMIO} | ZPlash` };

const CORREO = "contacto@zplash.cl";

export default function BasesSorteoPage() {
  const premio =
    SORTEO_LAVADOS_POR_GANADOR === 1
      ? `${SORTEO_GANADORES} ganadores, cada uno con 1 Lavado Full Túnel`
      : `${SORTEO_GANADORES} ganadores, cada uno con ${SORTEO_LAVADOS_POR_GANADOR} Lavados Full Túnel`;

  const secciones: { titulo: string; puntos: React.ReactNode[] }[] = [
    {
      titulo: "1. Organizador",
      puntos: [
        "SERVICIOS E INVERSIONES LAS AGUILAS SPA, RUT 76.969.928-7, que opera ZPlash Car Wash en Prieto Norte 71, Temuco, Chile (\"ZPlash\").",
      ],
    },
    {
      titulo: "2. Vigencia",
      puntos: [`Las inscripciones están abiertas desde la publicación de estas bases hasta el ${SORTEO_CIERRE_TEXTO} (hora de Chile). El sorteo se realiza el ${SORTEO_FECHA_TEXTO}.`],
    },
    {
      titulo: "3. Quiénes pueden participar",
      puntos: [
        "Personas naturales mayores de 18 años con domicilio en Chile.",
        "No pueden participar los trabajadores de ZPlash ni sus familiares directos.",
        "La participación es gratuita y no exige ninguna compra.",
      ],
    },
    {
      titulo: "4. Cómo participar",
      puntos: [
        <>
          Inscribirse en <Link href="/sorteo">zplash.cl/sorteo</Link> con nombre, correo, celular y la patente de un vehículo.
        </>,
        "También participan automáticamente, sin inscribirse, todos los clientes de ZPlash cuya ficha tenga nombre, correo y celular válidos el día del sorteo.",
        "Una participación por patente y una por correo. Cada inscripción recibe un número de participación.",
        "Las inscripciones con datos falsos, de terceros sin su consentimiento o hechas con medios automatizados quedan fuera del sorteo.",
      ],
    },
    {
      titulo: "5. Premio",
      puntos: [
        `${SORTEO_PREMIO} en total: ${premio}.`,
        `El premio queda cargado a la patente inscrita y se usa en el local de ZPlash ${SORTEO_DIAS_CANJE_TEXTO}, hasta el ${SORTEO_PREMIO_VALIDO_HASTA_TEXTO} (incluido). Es personal, intransferible a otra patente y no se puede cambiar por dinero ni por otro servicio.`,
        "El premio es para la patente inscrita y solo vale si esa patente es del participante o de un vehículo que usa con autorización de su dueño. Si gana una patente inscrita por otra persona, el premio no vale y se sortea un suplente.",
      ],
    },
    {
      titulo: "6. Sorteo y aviso a los ganadores",
      puntos: [
        "Los ganadores se eligen al azar entre todas las inscripciones válidas, con un sistema computacional que no permite intervención manual.",
        "Se avisa a cada ganador por correo y por teléfono a los datos inscritos. Si un ganador no responde dentro de 7 días o no cumple estas bases, su premio se entrega a un suplente sorteado de la misma forma.",
        "ZPlash puede publicar el resultado mostrando solo parte de la patente y el nombre de pila de los ganadores.",
      ],
    },
    {
      titulo: "7. Descuento de bienvenida",
      puntos: [
        `Las patentes que nunca han venido a ZPlash (sin visitas, compras, plan ni tarjeta inscrita) reciben al inscribirse ${fmtCLP(SORTEO_CUPON_VALOR)} de descuento para su primer Lavado Full Túnel, guardados en la patente, válidos por ${SORTEO_CUPON_DIAS} días desde la inscripción. Es independiente del resultado del sorteo.`,
      ],
    },
    {
      titulo: "8. Datos personales",
      puntos: [
        <>
          Los datos inscritos se usan para el sorteo, para avisar a los ganadores, para crear la ficha de cliente de las patentes nuevas y para enviar
          novedades y promociones de ZPlash por correo y SMS. Puedes pedir que no te enviemos promociones o que borremos tus datos escribiendo a{" "}
          <a href={`mailto:${CORREO}`}>{CORREO}</a>. Más detalle en la <Link href="/privacidad">política de privacidad</Link>.
        </>,
        "Si la patente o el correo ya tienen ficha de cliente en ZPlash, la inscripción no modifica esa ficha: solo se acepta si el correo o el celular inscritos coinciden con los registrados en ella, y participa con el nombre, correo y celular registrados. Si a la ficha le falta alguno de esos datos, se avisa por el medio de contacto registrado para completarlo en Mi Cuenta (zplash.cl/cliente) o en el local; con los datos completos participa automáticamente.",
      ],
    },
    {
      titulo: "9. Meta",
      puntos: ["Esta promoción no está patrocinada, avalada, administrada ni asociada de ninguna manera a Meta, Facebook ni Instagram."],
    },
    {
      titulo: "10. Aceptación",
      puntos: [
        "Inscribirse implica aceptar estas bases. ZPlash puede corregirlas por causa justificada, avisándolo en esta misma página, sin afectar a quienes ya están inscritos.",
      ],
    },
  ];

  return (
    <div id="app">
      <ClienteHeader titulo="Bases del sorteo" volverHref="/sorteo" />
      <div className="content" style={{ maxWidth: 760 }}>
        <h2 className="section-title">Bases del sorteo de {SORTEO_PREMIO}</h2>
        {secciones.map((s) => (
          <div className="card" key={s.titulo} style={{ marginBottom: 18 }}>
            <h3>{s.titulo}</h3>
            <ul className="faq-answer-list">
              {s.puntos.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
