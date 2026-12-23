"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { VehiculoSesion } from "@/lib/sesionCliente";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { enAppNativa } from "@/lib/appNativa";
import { fmtCLP, fmtDate, fmtFecha, patentesQueRecibenTarjeta } from "@/lib/helpers";
import type { OfertaPlan } from "@/lib/helpers";
import { useSesionCliente } from "@/hooks/useSesionCliente";
import { TicketsYCuponesSection, type CuponCuenta } from "@/components/cliente/miCuenta/TicketsYCuponesSection";
import { VehiculoCard } from "@/components/cliente/miCuenta/VehiculoCard";
import { AgregarPatente } from "@/components/cliente/miCuenta/AgregarPatente";
import { OtpLoginForm } from "@/components/cliente/miCuenta/OtpLoginForm";
import { ActivarNotificaciones } from "@/components/cliente/miCuenta/ActivarNotificaciones";
import { RenovacionLegacyCard } from "@/components/cliente/miCuenta/RenovacionLegacyCard";
import { AgregarTarjeta } from "@/components/cliente/miCuenta/AgregarTarjeta";
import { EliminarTarjeta } from "@/components/cliente/miCuenta/EliminarTarjeta";
import { PausarTarjeta } from "@/components/cliente/miCuenta/PausarTarjeta";
import { CompartirTarjeta } from "@/components/cliente/miCuenta/CompartirTarjeta";
import { DatosContactoSection } from "@/components/cliente/miCuenta/DatosContactoSection";
import { DatosFacturacionSection } from "@/components/cliente/miCuenta/DatosFacturacionSection";
import { AvisoPoliticas } from "@/components/cliente/miCuenta/AvisoPoliticas";
import { LibroComentarios } from "@/components/cliente/miCuenta/LibroComentarios";
import { PromoModal } from "@/components/cliente/miCuenta/PromoModal";
import { InvitarAmigo, type ReferidosPatente } from "@/components/cliente/miCuenta/InvitarAmigo";
import { EliminarCuenta } from "@/components/cliente/miCuenta/EliminarCuenta";
import { Aparece, BarraPestanas, SaludoApp, type Pestana } from "@/components/cliente/miCuenta/PiezasApp";
import { FilaEnVivo } from "@/components/cliente/miCuenta/FilaEnVivo";
import { RewardsApp, type Rewards } from "@/components/cliente/miCuenta/RewardsApp";
import { GestionTicketsApp, type EnvioCuenta } from "@/components/cliente/miCuenta/GestionTicketsApp";
import { CitasApp } from "@/components/cliente/miCuenta/CitasApp";
import { BeneficiosApp } from "@/components/cliente/miCuenta/BeneficiosApp";
import { beneficiosDeLaCuenta } from "@/lib/helpers/beneficiosCuenta";
import { TicketDescuento } from "@/components/cliente/miCuenta/TicketDescuento";
import { ChasisApp } from "@/components/cliente/miCuenta/ChasisApp";
import { ComprarAbierto } from "@/components/cliente/miCuenta/ComprarAbierto";
import { ElegirPatenteCompra } from "@/components/cliente/miCuenta/ElegirPatenteCompra";
import Patente from "@/components/cliente/Patente";
import { HistorialCuenta, type Compra } from "@/components/cliente/miCuenta/HistorialCuenta";
import type { PasadaCliente } from "@/lib/helpers/ingresos";

interface Tarjeta {
  patente: string;
  cardTipo: string | null;
  cardUltimosDigitos: string | null;
  estado: string;
  proximoCobro: string | null;
  /** Guardada al comprar tickets: compra de un toque, no renueva el plan. */
  soloCompras?: boolean;
  /** De solo compras y guardada con otro correo: esta sesión no la puede gastar. */
  ajena?: boolean;
}
interface RenovacionLegacy {
  patente: string;
  desde: string;
}
interface Detailing {
  id: string;
  patente: string;
  fechaHora: string;
  estado: string;
  servicios: string[];
}
interface LavadosPeriodo {
  usados: number;
  incluidos: number;
  reponeEl: string;
  adicional?: { precio: number; vence: string };
}

const sinCambios = () => () => {};

// En Comprar de la app, elegido en vez de una patente: tickets para cualquier
// auto. En minúsculas no calza con ninguna patente (van normalizadas).
const ABIERTO = "abierto";

function CuentaBar({ email, onLogout }: { email: string; onLogout: () => void }) {
  return (
    <header className="cuenta-top">
      <div className="cuenta-top-quien">
        <span className="cuenta-avatar" aria-hidden>
          {email.trim().charAt(0).toUpperCase() || "Z"}
        </span>
        <div>
          <strong>{email}</strong>
          <small>Tu cuenta Zplash</small>
        </div>
      </div>
      <button type="button" className="logout-btn" onClick={onLogout}>
        Cerrar sesión
      </button>
    </header>
  );
}

// Resumen de arriba de Mi Cuenta web (look "vidrio", 25-nov-2026)
function ResumenCuenta({ items }: { items: { titulo: string; valor: string; detalle: string; destacado?: boolean }[] }) {
  return (
    <div className="cuenta-resumen">
      {items.map((it) => (
        <article key={it.titulo} className={it.destacado ? "cuenta-metrica destacada" : "cuenta-metrica"}>
          <span className="cuenta-metrica-titulo">{it.titulo}</span>
          <strong className="cuenta-metrica-valor">{it.valor}</strong>
          <span className="cuenta-metrica-detalle">{it.detalle}</span>
        </article>
      ))}
    </div>
  );
}

export default function MiCuentaTab({ registro = false }: { registro?: boolean }) {
  const { sesion, cargando, refrescar, cerrar } = useSesionCliente();
  const [tarjetas, setTarjetas] = useState<Tarjeta[]>([]);
  const [detailing, setDetailing] = useState<Detailing[]>([]);
  const [compras, setCompras] = useState<Compra[]>([]);
  const [pasadas, setPasadas] = useState<PasadaCliente[]>([]);
  const [cupones, setCupones] = useState<CuponCuenta[]>([]);
  const [envios, setEnvios] = useState<EnvioCuenta[]>([]);
  const [descuentos, setDescuentos] = useState<Record<string, { codigo: string; beneficio: string; fechaCaducidad?: string; soloWeb?: boolean; soloPlanX3?: boolean; soloLavado?: boolean }>>({});
  const [renovacionesLegacy, setRenovacionesLegacy] = useState<RenovacionLegacy[]>([]);
  const [ofertas, setOfertas] = useState<Record<string, OfertaPlan>>({});
  // Por patente: le queda el lavado gratis de la promo de reactivación (ver
  // /api/cliente/mi-cuenta). Solo se anuncia junto con una tarjeta activa,
  // que es lo que dispara el cobro que lo emite.
  const [ticketsReactivacion, setTicketsReactivacion] = useState<Record<string, boolean>>({});
  const [lavados, setLavados] = useState<Record<string, LavadosPeriodo>>({});
  const [rewards, setRewards] = useState<Rewards | null>(null);
  // Ya aceptó los avisos y la ubicación en la app: puede ver la fila en vivo.
  const [permisosApp, setPermisosApp] = useState(false);
  // undefined = todavía no llega la respuesta de /api/cliente/mi-cuenta. Sin
  // ese tercer estado el aviso de políticas parpadea en cada carga para quien
  // ya aceptó.
  const [politicasAceptadas, setPoliticasAceptadas] = useState<boolean | undefined>(undefined);
  const [descuentoReferido, setDescuentoReferido] = useState(0);
  const [referidos, setReferidos] = useState<Record<string, ReferidosPatente>>({});

  const cargarMiCuenta = useCallback(() => {
    fetch("/api/cliente/mi-cuenta")
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            tarjetas: Tarjeta[];
            detailing: Detailing[];
            compras: Compra[];
            pasadas?: PasadaCliente[];
            renovacionesLegacy: RenovacionLegacy[];
            ofertas: Record<string, OfertaPlan>;
            ticketsReactivacion: Record<string, boolean>;
            lavados: Record<string, LavadosPeriodo>;
            rewards?: Rewards;
            cupones: CuponCuenta[];
            envios?: EnvioCuenta[];
            descuentos: Record<string, { codigo: string; beneficio: string; fechaCaducidad?: string; soloWeb?: boolean; soloPlanX3?: boolean; soloLavado?: boolean }>;
            politicasAceptadas: boolean;
            descuentoReferido: number;
            referidos: Record<string, ReferidosPatente>;
          } | null
        ) => {
          if (!data) return;
          setTarjetas(data.tarjetas);
          setDetailing(data.detailing);
          setCompras(data.compras);
          setPasadas(data.pasadas || []);
          setRenovacionesLegacy(data.renovacionesLegacy || []);
          setOfertas(data.ofertas || {});
          setTicketsReactivacion(data.ticketsReactivacion || {});
          setLavados(data.lavados || {});
          setRewards(data.rewards || null);
          setCupones(data.cupones || []);
          setEnvios(data.envios || []);
          setDescuentos(data.descuentos || {});
          setPoliticasAceptadas(data.politicasAceptadas);
          setDescuentoReferido(data.descuentoReferido || 0);
          setReferidos(data.referidos || {});
        }
      );
  }, []);

  useEffect(() => {
    if (!sesion) return;
    cargarMiCuenta();
  }, [sesion, cargarMiCuenta]);

  // Dentro de la app nativa Mi Cuenta se reparte en 5 pestañas (Inicio,
  // Comprar, Tickets, Invita, Cuenta) con barra abajo; la web sigue en una sola página.
  const nativa = useSyncExternalStore(sinCambios, enAppNativa, () => false);
  // ?ver=comprar: viene de vuelta de la agenda del chasis (ver ChasisApp).
  const verComprar = useSearchParams().get("ver") === "comprar";
  const [pestana, setPestana] = useState<Pestana>(verComprar ? "comprar" : "inicio");
  const [patenteComprar, setPatenteComprar] = useState("");
  // La ventana que pregunta la patente al entrar a Comprar. Con la patente ya
  // sabida (irAComprar) no sale.
  const [preguntaPatente, setPreguntaPatente] = useState(verComprar);
  const cambiarPestana = (p: Pestana) => {
    setPestana(p);
    setPreguntaPatente(p === "comprar");
    window.scrollTo({ top: 0 });
  };
  const elegirPatente = (patente: string) => {
    setPatenteComprar(patente);
    setPreguntaPatente(false);
  };
  const irAComprar = (patente: string) => {
    cambiarPestana("comprar");
    elegirPatente(patente);
  };

  if (cargando) return null;

  if (!sesion) {
    return <OtpLoginForm onSuccess={refrescar} registro={registro} />;
  }

  const tarjetaDe = (patente: string) => {
    // "activa" es cobrable directo (ver cobrarOfertaOneclick), y la
    // pausada por el candado del X5 también: /cobrar-oferta registra la
    // aceptación antes de cobrar y eso la vuelve a activar (ver
    // registrarAceptacionX5). Sin esto el cliente con la tarjeta ya
    // guardada iba a Transbank a digitarla de nuevo. Una "suspendida"
    // sigue guardada pero el cron tampoco la cobra.
    // La de solo compras que guardó otro correo no se gasta desde acá (el
    // servidor la rechaza): esa patente paga por Webpay.
    const t = tarjetas.find(
      (x) => x.patente === patente && !x.ajena && (x.estado === "activa" || x.estado === "pausada_validacion_x5")
    );
    return t
      ? {
          cardTipo: t.cardTipo,
          cardUltimosDigitos: t.cardUltimosDigitos,
          soloCompras: !!t.soloCompras,
          pausadaX5: t.estado === "pausada_validacion_x5",
        }
      : undefined;
  };

  const vehiculoCard = (v: VehiculoSesion, vista: "completa" | "estado" | "ofertas" = "completa") => (
    <VehiculoCard
      key={v.patente}
      v={v}
      oferta={ofertas[v.patente]}
      ticketReactivacion={!!ticketsReactivacion[v.patente]}
      lavados={lavados[v.patente]}
      descuento={descuentos[v.patente]}
      tarjeta={tarjetaDe(v.patente)}
      // Misma lista que pinta la RenovacionLegacyCard más abajo: ya
      // viene sin los que migraron a una tarjeta Oneclick activa.
      renovacionWoo={renovacionesLegacy.some((r) => r.patente === v.patente)}
      email={sesion.email}
      onActualizado={refrescar}
      vista={vista}
      onVerOpciones={() => irAComprar(v.patente)}
    />
  );

  const sinVehiculos = (
    <p className="card" style={{ color: "var(--gray)", fontSize: 14, marginBottom: 26 }}>
      No tienes vehículos en tu cuenta.
    </p>
  );

  const resto = (
    <>
      {/* El Detailing se dejó de vender (oct-2026): solo queda el historial de quien tiene. */}
      {detailing.length > 0 && (
        <>
          <h3 style={{ marginBottom: 12 }}>Servicios de Detailing agendados</h3>
          <div className="card-grid" style={{ marginBottom: 26 }}>
            {detailing.map((d) => (
              <div className="vehicle-card" key={d.id}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <Patente patente={d.patente} />
                  <span className={`status-pill ${d.estado === "agendado" ? "warn" : d.estado === "completado" ? "ok" : "bad"}`}>
                    {d.estado === "agendado" ? "Agendado" : d.estado === "completado" ? "Completado" : "Cancelado"}
                  </span>
                </div>
                <div className="plan-nombre">{d.servicios.join(", ")}</div>
                <div style={{ color: "var(--gray)", fontSize: 12.5 }}>{fmtDate(d.fechaHora)}</div>
              </div>
            ))}
          </div>
        </>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, flexWrap: "wrap", gap: 10 }}>
        <h3 style={{ margin: 0 }}>Tarjetas registradas</h3>
        <AgregarTarjeta vehiculos={sesion.vehiculos} emailDefault={sesion.email} />
      </div>
      {tarjetas.length > 0 || renovacionesLegacy.length > 0 ? (
        <div className="card-grid" style={{ marginBottom: 26 }}>
          {tarjetas.map((t) => (
            <div className="vehicle-card" key={t.patente}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <Patente patente={t.patente} />
                <span className={`status-pill ${t.estado === "activa" ? "ok" : "warn"}`}>
                  {t.estado === "suspendida"
                    ? "Renovación en pausa"
                    : t.estado === "pausada_validacion_x5"
                      ? "En pausa: falta aceptar el Plan X5"
                      : t.ajena
                        ? "Guardada por otra persona"
                        : t.soloCompras
                          ? "Para compras de un toque"
                          : t.proximoCobro
                            ? "Renovación automática activa"
                            : "Activa"}
                </span>
              </div>
              <div className="plan-nombre">
                {t.cardTipo} terminada en {t.cardUltimosDigitos}
              </div>
              {t.estado === "activa" && !t.ajena && (
                <CompartirTarjeta
                  patente={t.patente}
                  // Misma regla que aplica el servidor al copiarla. `tarjetas`
                  // ya viene filtrado a activa/suspendida desde la API.
                  cuantosSinTarjeta={
                    patentesQueRecibenTarjeta(
                      t.patente,
                      sesion.vehiculos.map((v) => v.patente),
                      tarjetas.map((otra) => otra.patente)
                    ).length
                  }
                  onCompartida={cargarMiCuenta}
                />
              )}
              {/* La de solo compras no renueva nada: no hay renovación que pausar. */}
              {(t.estado === "activa" || t.estado === "suspendida") && !t.soloCompras && (
                <PausarTarjeta patente={t.patente} pausada={t.estado === "suspendida"} onCambio={cargarMiCuenta} />
              )}
              <EliminarTarjeta patente={t.patente} onEliminada={cargarMiCuenta} soloCompras={!!t.soloCompras} />
            </div>
          ))}
          {renovacionesLegacy.map((r) => (
            <RenovacionLegacyCard key={r.patente} patente={r.patente} desde={r.desde} />
          ))}
        </div>
      ) : (
        <p className="card" style={{ color: "var(--gray)", fontSize: 14, marginBottom: 26 }}>
          No tienes tarjetas registradas — usa &quot;+ Agregar tarjeta&quot; arriba para guardar una.
        </p>
      )}

      <DatosFacturacionSection vehiculos={sesion.vehiculos} onActualizado={refrescar} />

      <LibroComentarios />

      <HistorialCuenta compras={compras} pasadas={pasadas} />

      {/* El aviso de arriba desaparece al aceptar, pero el texto tiene que
          seguir a mano: este enlace queda siempre. */}
      <p style={{ marginTop: 26, fontSize: 13, color: "var(--gray)" }}>
        <a href="/politicas" target="_blank" rel="noopener noreferrer">
          Políticas de Funcionamiento y Garantía
        </a>
      </p>
    </>
  );

  const avisosArriba = (
    <>
      <PromoModal />
      {politicasAceptadas === false && <AvisoPoliticas onAceptado={() => setPoliticasAceptadas(true)} />}
      <ActivarNotificaciones onPermisosApp={setPermisosApp} />
    </>
  );
  const invitar = (resumen: boolean) => (
    <InvitarAmigo patentes={sesion.vehiculos.map((v) => v.patente)} valor={descuentoReferido} referidos={referidos} resumen={resumen} />
  );
  const datosContacto = <DatosContactoSection email={sesion.email} nombre={sesion.nombre} telefono={sesion.telefono} onActualizado={refrescar} />;
  const tickets = <TicketsYCuponesSection cupones={cupones} vehiculos={sesion.vehiculos} onAgregado={cargarMiCuenta} />;

  if (nativa) {
    // Sin vehículos solo queda "Abierto".
    const vCompra = patenteComprar === ABIERTO ? undefined : (sesion.vehiculos.find((v) => v.patente === patenteComprar) ?? sesion.vehiculos[0]);
    const beneficios = beneficiosDeLaCuenta({ patentes: sesion.vehiculos.map((v) => v.patente), descuentos, ofertas, ticketsReactivacion, cupones });
    const patenteAgregada = (p: string) => {
      elegirPatente(p);
      refrescar();
    };
    const descuentoCompra = vCompra && beneficios.find((b) => b.descuento && b.patente === vCompra.patente);
    return (
      <div className="app-tabs-contenido">
        {pestana === "inicio" && (
          <>
            <SaludoApp nombre={sesion.nombre} categoria={rewards?.nivel} />
            {rewards && (
              <Aparece>
                <RewardsApp fidelidad={rewards.fidelidad} regaloDisponible={rewards.regaloDisponible} />
              </Aparece>
            )}
            {avisosArriba}
            {sesion.vehiculos.length === 0 && sinVehiculos}
            <CitasApp citas={detailing} onCambio={cargarMiCuenta} />
            <BeneficiosApp
              beneficios={beneficios}
              variosAutos={sesion.vehiculos.length > 1}
              onIr={(b) => (b.destino === "comprar" && b.patente ? irAComprar(b.patente) : cambiarPestana("tickets"))}
            />
            {permisosApp && <FilaEnVivo />}
          </>
        )}
        {pestana === "comprar" && (
          <>
            <div className="app-elegir" role="group" aria-label="Para qué patente compras">
              <button type="button" aria-pressed={!vCompra} onClick={() => setPatenteComprar(ABIERTO)}>
                <span className="patente-cl abierto">ABIERTO</span>
              </button>
              {sesion.vehiculos.map((v) => (
                <button key={v.patente} type="button" aria-pressed={v === vCompra} onClick={() => setPatenteComprar(v.patente)}>
                  <Patente patente={v.patente} />
                  {v.alias && <small>{v.alias}</small>}
                </button>
              ))}
              <AgregarPatente atajo onAgregado={patenteAgregada} />
            </div>
            <ElegirPatenteCompra
              abierta={preguntaPatente}
              vehiculos={sesion.vehiculos}
              onElegir={elegirPatente}
              onAbierto={() => elegirPatente(ABIERTO)}
              onAgregada={patenteAgregada}
              onCerrar={() => setPreguntaPatente(false)}
            />
            {descuentoCompra?.descuento && (
              <div className="app-descuento-compra">
                <TicketDescuento
                  valor={descuentoCompra.valor}
                  {...descuentoCompra.descuento}
                  uso={descuentoCompra.descuento.enCompra ?? descuentoCompra.descuento.uso}
                />
              </div>
            )}
            {vCompra ? vehiculoCard(vCompra, "ofertas") : <ComprarAbierto />}
            <ChasisApp patente={vCompra?.patente} />
          </>
        )}
        {pestana === "tickets" && <GestionTicketsApp cupones={cupones} envios={envios} vehiculos={sesion.vehiculos} onCambio={cargarMiCuenta} />}
        {pestana === "invita" &&
          (descuentoReferido > 0 && sesion.vehiculos.length > 0 ? (
            invitar(true)
          ) : (
            <p className="card" style={{ color: "var(--gray)", fontSize: 14 }}>
              Agrega un vehículo a tu cuenta para invitar amigos.
            </p>
          ))}
        {pestana === "cuenta" && (
          <>
            {datosContacto}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20, flexWrap: "wrap", gap: 10 }}>
              <h3 style={{ margin: 0 }}>Mis vehículos</h3>
              <AgregarPatente onAgregado={refrescar} />
            </div>
            {sesion.vehiculos.length > 0 && (
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 14, marginBottom: 26 }}>
                {sesion.vehiculos.map((v, i) => (
                  <Aparece key={v.patente} orden={i}>
                    {vehiculoCard(v, "estado")}
                  </Aparece>
                ))}
              </div>
            )}
            {resto}
            <div className="card" style={{ marginTop: 20, display: "grid", gap: 10 }}>
              <button type="button" className="btn ghost" style={{ marginTop: 0 }} onClick={cerrar}>
                Cerrar sesión
              </button>
              <EliminarCuenta onEliminada={refrescar} />
            </div>
            {/* Google Play exige que la política se pueda abrir desde la app. */}
            <p style={{ textAlign: "center", margin: "16px 0 0", fontSize: 13 }}>
              <Link href="/privacidad" style={{ color: "var(--gray)" }}>
                Política de privacidad
              </Link>
            </p>
          </>
        )}
        <BarraPestanas actual={pestana} onCambiar={cambiarPestana} />
      </div>
    );
  }

  const alDia = sesion.vehiculos.filter((v) => v.estado.cls === "ok").length;
  const conCobro = tarjetas.filter((t) => t.estado === "activa" && !t.soloCompras).length;
  const ultima = compras[0];
  const resumen = [
    {
      titulo: "Vehículos",
      valor: String(sesion.vehiculos.length),
      detalle: sesion.vehiculos.length === 0 ? "Agrega tu patente" : `${alDia} con plan al día`,
      destacado: true,
    },
    { titulo: "Tickets y cupones", valor: String(cupones.length), detalle: cupones.length ? "Listos para usar" : "Sin tickets por ahora" },
    { titulo: "Tarjetas", valor: String(tarjetas.length), detalle: conCobro ? "Renovación automática activa" : "Sin cobro automático" },
    { titulo: "Última compra", valor: ultima ? fmtCLP(ultima.monto) : "—", detalle: ultima ? `${ultima.tipo} · ${fmtFecha(ultima.fecha)}` : "Aún no hay compras" },
  ];

  return (
    <div className="cuenta-glass">
      <CuentaBar email={sesion.email} onLogout={cerrar} />
      <main className="cuenta-stage">
      <div className="cuenta-stage-cabeza">
        <h1>Mi cuenta</h1>
        <p>Tus vehículos, planes, tickets y compras en un solo lugar.</p>
      </div>
      <ResumenCuenta items={resumen} />
      {avisosArriba}
      {tickets}
      {/* "Regala y gana" sacado de Mi Cuenta web el 25-nov-2026 (pedido del dueño); sigue en la pestaña Invita de la app */}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, flexWrap: "wrap", gap: 10 }}>
        <h3 style={{ margin: 0 }}>Mis vehículos</h3>
        <AgregarPatente onAgregado={refrescar} />
      </div>
      {sesion.vehiculos.length > 0 ? (
        // minmax más ancho que el .card-grid genérico: la cabecera de VehiculoCard
        // ahora lleva patente + plan + estado en una sola línea, y con columnas de
        // 260px ese texto se trunca demasiado agresivo en pantallas medianas/anchas.
        <div className="card-grid" style={{ marginBottom: 26, gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))" }}>
          {sesion.vehiculos.map((v) => vehiculoCard(v))}
        </div>
      ) : (
        sinVehiculos
      )}
      {datosContacto}
      {resto}
      <div style={{ marginTop: 10 }}>
        <EliminarCuenta onEliminada={refrescar} />
      </div>
      </main>
    </div>
  );
}
