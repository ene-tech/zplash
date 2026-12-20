import type { Metadata } from "next";
import { Calendar, CreditCard } from "lucide-react";
import { fmtCLP } from "@/lib/helpers";
import { obtenerContenidoServicio, IMAGEN_SERVICIO_GENERICA } from "@/lib/servicioContenido";
import { getPreciosPublicos } from "@/lib/preciosPublicos";
import ProductoHero from "@/components/cliente/ProductoHero";
import ClienteHeader from "@/components/cliente/ClienteHeader";
import AgendarServicio from "@/components/cliente/AgendarServicio";
import AgendarPorPantallas from "@/components/cliente/agendar/AgendarPorPantallas";
import { ADICIONALES_AGENDA_WEB } from "@/lib/agendaWeb";
import { vehiculoDesdeUrl } from "@/lib/vehiculos";
import { TAMANOS_VEHICULO } from "@/types";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const servicio = (await getPreciosPublicos()).servicios.find((s) => s.id === id);
  if (!servicio) return { robots: { index: false } };
  return {
    title: `${servicio.nombre} en Temuco | ZPlash`,
    description: obtenerContenidoServicio(id).descripcion,
    alternates: { canonical: `/servicios/${id}` },
  };
}

export default async function ServicioLandingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<"tamano" | "marca" | "modelo" | "patente", string | string[] | undefined>>;
}) {
  const { id } = await params;
  // ?marca=Toyota&modelo=Hilux (o ?tamano=m si su auto no está en la lista):
  // viene de la portada con el auto ya elegido.
  const q = await searchParams;
  const vehiculoInicial = vehiculoDesdeUrl({ ...q, tamano: TAMANOS_VEHICULO.find((x) => x === q.tamano) ?? null });
  const precios = await getPreciosPublicos();
  const servicio = precios.servicios.find((s) => s.id === id);
  const adicionales = (ADICIONALES_AGENDA_WEB[id] ?? []).flatMap((x) => precios.servicios.find((s) => s.id === x) ?? []);
  const contenido = obtenerContenidoServicio(id);
  const imagen = contenido.imagen ?? IMAGEN_SERVICIO_GENERICA;

  // Precio según el auto (hoy solo el chasis): se agenda por pantallas.
  if (servicio?.preciosTamano) {
    return (
      <div id="app">
        <ClienteHeader titulo={servicio.nombre} volverHref="/#lavados" />
        <AgendarPorPantallas
          servicio={servicio}
          precios={servicio.preciosTamano}
          adicionales={adicionales.map((s) => ({ puntos: [], ...obtenerContenidoServicio(s.id), ...s }))}
          vehiculoInicial={vehiculoInicial}
          patenteInicial={typeof q.patente === "string" ? q.patente : undefined}
          bajada={contenido.bajada ?? contenido.descripcion}
          puntos={contenido.puntos ?? [contenido.descripcion]}
          regalo={contenido.regalo}
          fondo={contenido.fondo ?? { alto: imagen, ancho: imagen }}
        />
      </div>
    );
  }

  return (
    <div id="app">
      <ClienteHeader titulo={servicio?.nombre ?? "Servicio"} volverHref="/#lavados" />

      <div className="content">
        {!servicio ? (
          <div className="card">
            <p style={{ color: "var(--gray)", fontSize: 14 }}>No encontramos este servicio.</p>
          </div>
        ) : (
          <>
            <ProductoHero
              eyebrow={contenido.eyebrow ?? "Detailing"}
              titulo={servicio.nombre}
              descripcion={contenido.descripcion}
              imagen={imagen}
              videoUrl={contenido.videoUrl}
              features={[
                { icon: <Calendar />, titulo: "Elige tu hora en línea", detalle: "Ves las horas libres del local y eliges la que te acomode." },
                { icon: <CreditCard />, titulo: "Agenda gratis, pagas en el local", detalle: "No pagas nada al agendar. Te confirmamos por SMS y te recordamos el día antes." },
              ]}
            >
              <div className="price-row" style={{ marginTop: 20, marginBottom: 0 }}>
                <span className="new">{fmtCLP(servicio.precio)}</span>
              </div>
              <AgendarServicio servicioId={servicio.id} nombreServicio={servicio.nombre} />
            </ProductoHero>
          </>
        )}
      </div>
    </div>
  );
}
