import type { Metadata } from "next";
import ClienteHeader from "@/components/cliente/ClienteHeader";
import RecibirTickets from "@/components/cliente/linkSms/RecibirTickets";
import { envioPorToken } from "@/lib/enviosTickets";

// Link que reciben por correo y SMS quienes recibieron tickets de otra cuenta
// ("Regalar / asignar" de Mis tickets): escriben su patente y listo.
export const metadata: Metadata = { title: "Tus lavados | ZPlash", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function RegaloPage({ params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token;
  const envio = await envioPorToken(token);

  return (
    <div id="app">
      <ClienteHeader titulo={envio?.regalo ? "Tu regalo" : "Tus lavados"} />
      <div className="content link-sms">
        {!envio ? (
          <>
            <h2>Este link no existe</h2>
            <p className="hint">Revisa que esté completo, tal como te llegó por correo o SMS.</p>
          </>
        ) : (
          <RecibirTickets token={token} envio={envio} />
        )}
      </div>
    </div>
  );
}
