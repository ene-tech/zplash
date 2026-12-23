"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import CarritoBadge from "@/components/cliente/CarritoBadge";
import VolverBoton from "@/components/cliente/VolverBoton";
import type { PreciosPublicos } from "@/components/cliente/types";
import { usePagarForm } from "@/components/cliente/pagarForm/usePagarForm";
import { ContratarPlan } from "@/components/cliente/pagarForm/ContratarPlan";
import { PagoUnicoCard } from "@/components/cliente/pagarForm/PagoUnicoCard";
import { ResultadoBusqueda } from "@/components/cliente/pagarForm/ResultadoBusqueda";
import { ServicioDocumentoCard } from "@/components/cliente/pagarForm/ServicioDocumentoCard";
import { planDePartida } from "@/components/cliente/pagarForm/precioPlan";
import { type PlanOneclick, fmtCLP, isValidPatente, normPlate } from "@/lib/helpers";
import Patente from "@/components/cliente/Patente";

export default function PagarForm({ precios }: { precios: PreciosPublicos }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const r = usePagarForm();
  const [planElegido, setPlanElegido] = useState<PlanOneclick | null>(null);
  const promo = precios.promo2Lavados;
  // Promo 2 Lavados (ver PROMO_2_LAVADOS_KEY): precio 0 = apagada, y un link
  // viejo con ?item=promo_2_lavados cae al panel genérico de abajo.
  const hayPromo = promo.precio > 0;
  // Pack que pide el link (?item=promo_2_lavados / promo_5_lavados), si está
  // a la venta: mismo criterio de apagado que la de 2.
  const packPedido =
    r.item === "promo_2_lavados" ? precios.promo2Lavados : r.item === "promo_5_lavados" ? precios.promo5Lavados : null;
  const pack = packPedido && packPedido.precio > 0 ? packPedido : null;
  // lavado_unico/aspirado/pack ya piden su propia patente arriba en
  // PagoUnicoCard (que además cobra directo, sin pasar por "Buscar"): el panel
  // genérico de abajo sería un segundo campo de patente redundante para ese flujo.
  const esPagoUnico = r.item === "lavado_unico" || r.item === "aspirado" || !!pack;
  // La promo se ofrece a quien no tiene plan al día (vencido o sin plan, los
  // dos son "bad" en planStatus) o a la patente que no está registrada: al
  // cliente con plan vigente no le sirve.
  const ofrecerPromo = hayPromo && !!r.resultado && (!r.resultado.encontrado || r.resultado.estado?.cls === "bad");

  // Cada búsqueda vuelve al plan que le corresponde a esa patente.
  function buscar() {
    if (isValidPatente(normPlate(r.patente))) setPlanElegido(null);
    r.buscar();
  }

  const tarjetaPromo = ofrecerPromo && (
    <div className="card" style={{ marginTop: 16 }}>
      <p style={{ color: "var(--gray)", fontSize: 13.5, marginBottom: 6 }}>Promoción</p>
      <h3 style={{ marginBottom: 6 }}>
        🎟️ {promo.lavados} lavados Full Tunnel por {fmtCLP(promo.precio)}
      </h3>
      <p style={{ color: "var(--gray)", fontSize: 13.5, marginBottom: 12 }}>
        Para la patente <Patente patente={r.patente} />, a usar dentro de {promo.vigenciaDias}{" "}
        días. Quedan como tickets en tu cuenta: en el local basta con dar la patente.
      </p>
      {/* Un solo camino de compra: el mismo PagoUnicoCard de arriba
          (?item=), con la patente ya buscada. `item` sale de
          useSearchParams, así que el cambio de query lo muestra sin
          recargar. */}
      <Link
        href={`/pagar?item=promo_2_lavados&patente=${encodeURIComponent(normPlate(r.patente))}`}
        className="btn"
        style={{ marginTop: 0, textDecoration: "none" }}
      >
        Comprar la promo
      </Link>
    </div>
  );

  const serviciosPuntuales = precios.servicios.length > 0 && (
    <>
      <h3 style={{ margin: "24px 0 12px" }}>Servicios puntuales</h3>
      <div className="service-grid">
        {precios.servicios.map((s) => (
          <button
            key={s.id}
            className={`service-btn ${r.accionServicio?.id === s.id ? "selected" : ""}`}
            onClick={() => r.elegirServicio(s.id, s.nombre, s.precio)}
            disabled={r.pagando !== null || r.accionServicio !== null}
          >
            <div className="nombre">{s.nombre}</div>
            <div className="precio">{r.pagando === s.id ? "Redirigiendo..." : fmtCLP(s.precio)}</div>
          </button>
        ))}
      </div>
      {r.accionServicio && (
        <ServicioDocumentoCard
          accionServicio={r.accionServicio}
          telefono={r.telefono}
          setTelefono={r.setTelefono}
          pagando={r.pagando}
          err={r.err}
          onCancelar={r.cancelarServicio}
          onConfirmar={r.confirmarServicio}
        />
      )}
    </>
  );

  // Contratar el plan tiene su propia página, con la gráfica de su landing.
  if (r.item === "plan" || r.item === "plan_x3") {
    return (
      <div id="app">
        <ContratarPlan r={r} precios={precios}>
          {tarjetaPromo}
        </ContratarPlan>
        <div className="content" style={{ maxWidth: 640 }}>
          {serviciosPuntuales}
        </div>
      </div>
    );
  }

  return (
    <div className="content" style={{ maxWidth: 640 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <VolverBoton href="/cliente" label="Volver a Inicio" style={{ marginBottom: 0 }} />
        <CarritoBadge />
      </div>

      {r.item === "lavado_unico" && (
        <PagoUnicoCard
          icono="🚿"
          titulo="Lavado Full Tunnel"
          precio={precios.lavadoUnico.precio}
          tipo="lavado_unico"
          patente={r.patente}
          setPatente={r.setPatente}
          telefono={r.telefono}
          setTelefono={r.setTelefono}
          err={r.err}
          pagando={r.pagando}
          onPagar={(tipo, datosDocumento) => r.pagar(tipo, undefined, undefined, datosDocumento)}
          onPagarGuardandoTarjeta={(email) => r.pagarGuardandoTarjeta("lavado_unico", email)}
        />
      )}

      {r.item === "aspirado" && (
        <PagoUnicoCard
          icono="🧹"
          titulo="Uso Zona Aspirado Autoservicio"
          precio={precios.zonaAspirado.precio}
          tipo="aspirado"
          patente={r.patente}
          setPatente={r.setPatente}
          telefono={r.telefono}
          setTelefono={r.setTelefono}
          err={r.err}
          pagando={r.pagando}
          onPagar={(tipo, datosDocumento) => r.pagar(tipo, undefined, undefined, datosDocumento)}
        />
      )}

      {pack && (
        <PagoUnicoCard
          icono="🎟️"
          titulo={`${pack.lavados} Tickets de Lavado Full Tunnel · para un auto, ${pack.vigenciaDias} días`}
          precio={pack.precio}
          tipo={r.item as "promo_2_lavados" | "promo_5_lavados"}
          patente={r.patente}
          setPatente={r.setPatente}
          telefono={r.telefono}
          setTelefono={r.setTelefono}
          err={r.err}
          pagando={r.pagando}
          onPagar={(tipo, datosDocumento) => r.pagar(tipo, undefined, undefined, datosDocumento)}
          onPagarGuardandoTarjeta={(email) => r.pagarGuardandoTarjeta(r.item as "promo_2_lavados" | "promo_5_lavados", email)}
        />
      )}

      {!esPagoUnico && (
        <>
          <div className="scan-panel">
            <h2>Pagar en ZPlash</h2>
            <p className="hint">Ingresa tu patente para renovar tu plan o pagar un servicio.</p>
            <input
              ref={inputRef}
              className="plate-input patente-cl-input"
              value={r.patente}
              onChange={(e) => r.setPatente(e.target.value.toUpperCase())}
              onKeyDown={(e) => e.key === "Enter" && buscar()}
              placeholder="AB1234"
              maxLength={6}
            />
            <div className="err">{r.err}</div>
            <button className="btn" onClick={buscar} disabled={r.buscando}>
              {r.buscando ? "Buscando..." : "Buscar"}
            </button>
          </div>

          {r.resultado && (
            <div className={`result-card ${r.resultado.encontrado ? "found" : "notfound"}`}>
              <ResultadoBusqueda
                precios={precios}
                resultado={r.resultado}
                plan={planElegido ?? planDePartida(r.item, r.resultado)}
                setPlan={setPlanElegido}
                email={r.email}
                setEmail={r.setEmail}
                telefono={r.telefono}
                setTelefono={r.setTelefono}
                inscribiendo={r.inscribiendo}
                activarAutomatica={r.activarAutomatica}
              />
            </div>
          )}

          {tarjetaPromo}
        </>
      )}

      {serviciosPuntuales}
    </div>
  );
}
