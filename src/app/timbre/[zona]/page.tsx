import type { Metadata } from "next";
import ClienteHeader from "@/components/cliente/ClienteHeader";
import BotonTimbre from "@/components/cliente/BotonTimbre";
import { nombreZonaTimbre } from "@/lib/timbre/zonas";

// Lo abre el QR pegado en cada zona del local (ver @/lib/timbre/zonas).
export const metadata: Metadata = { title: "¿Necesitas ayuda? | ZPlash", robots: { index: false, follow: false } };

export default async function TimbrePage({ params }: { params: Promise<{ zona: string }> }) {
  const { zona } = await params;
  const nombre = nombreZonaTimbre(zona);

  return (
    <div id="app">
      <ClienteHeader titulo="¿Necesitas ayuda?" />
      <div className="content link-sms">
        {nombre ? (
          <BotonTimbre zona={zona} nombreZona={nombre} />
        ) : (
          <>
            <h2>Este QR no es válido</h2>
            <p className="hint">Acércate al mesón y te atendemos.</p>
          </>
        )}
      </div>
    </div>
  );
}
