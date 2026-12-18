"use client";

import { fmtCLP } from "@/lib/helpers";
import { obtenerContenidoServicio, IMAGEN_SERVICIO_GENERICA } from "@/lib/servicioContenido";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import Link from "next/link";
import ProductoBanner from "@/components/cliente/ProductoBanner";

export interface DetailingServicioPreview {
  id: string;
  nombre: string;
  precio: number;
}

// Quick view al pinchar un servicio de Detailing (antes navegaba directo a
// /servicios/[id], que sigue existiendo pero ahora es secundaria). Adaptado
// de un template de "product quick preview" de Tailwind Plus: se sacaron
// color/talla/reseñas (no aplican a un servicio de detailing) y "Add to
// bag" quedó como "Agendar hora gratis", que lleva a /servicios/[id].
export default function DetailingQuickView({
  servicio,
  onClose,
}: {
  servicio: DetailingServicioPreview | null;
  onClose: () => void;
}) {
  const contenido = servicio ? obtenerContenidoServicio(servicio.id) : null;

  return (
    <Dialog open={!!servicio} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        {servicio && contenido && (
          <>
            <ProductoBanner imagen={contenido.imagen ?? IMAGEN_SERVICIO_GENERICA} alt={servicio.nombre} videoUrl={contenido.videoUrl} />
            <DialogHeader>
              <DialogTitle className="text-xl font-bold">{servicio.nombre}</DialogTitle>
            </DialogHeader>
            <div className="price-row" style={{ marginBottom: 0 }}>
              <span className="new">{fmtCLP(servicio.precio)}</span>
            </div>
            <p style={{ color: "var(--gray)", fontSize: 14, lineHeight: 1.6 }}>{contenido.descripcion}</p>
            {/* Desde 18-dic-2026 los adicionales se agendan gratis en
                /servicios/[id] (día y hora de la Agenda, se paga en el local). */}
            <Link
              href={`/servicios/${servicio.id}`}
              className="btn"
              style={{ textDecoration: "none", display: "flex", justifyContent: "center", width: "100%" }}
            >
              Agendar hora gratis
            </Link>
            <p style={{ color: "var(--gray)", fontSize: 13, textAlign: "center", margin: 0 }}>
              No pagas nada ahora: pagas en el local.
            </p>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
