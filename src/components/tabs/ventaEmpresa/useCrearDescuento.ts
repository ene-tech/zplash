"use client";

import { useState, type RefObject } from "react";
import { useAppData } from "@/context/AppContext";
import { PATENTE_FORMATO_MSG, generarCodigoCupon, inicioDelDiaSantiago, isValidPatente, normPlate, parsearPatentes, uid } from "@/lib/helpers";
import type { CanalCupon, Cupon } from "@/types";
import { leerCorreoCuenta } from "./correoCuenta";

type CrearDescuentoRefs = {
  dNombreRef: RefObject<HTMLInputElement | null>;
  dCaducidadRef: RefObject<HTMLInputElement | null>;
  dPatenteRef: RefObject<HTMLInputElement | null>;
};

// Genera un código de descuento (resta % o monto fijo del precio a cobrar al
// canjearlo desde el perfil operador) — distinto de un cupón "vale", nunca
// se registra como venta acá. Puede quedar abierto (cualquier patente) o
// asignado a una o varias (lo usa una vez cualquiera de ellas), y con dos límites opcionales: solo clientes
// nuevos (patente sin ficha) y un uso por patente (el código no muere en el
// primer canje). `canal` decide además dónde se puede cobrar: mesón, web o
// ambos. Ver resolverDescuento/cuponValeEnCanal en @/lib/helpers/cupones.
//
// El correo (el que se escribe en B2B/Tickets, o el de `cliente` cuando se
// emite desde su ficha) se guarda en el descuento, que es lo que lo deja en "Mis tickets y cupones" de Mi Cuenta (ver
// cuponesDeLaCuentaWhere) y en la ficha aunque sea abierto (sin patente), para
// que lo use en cualquier auto o lo comparta. Mismo criterio que
// useGenerarCupones con los tickets.
export function useCrearDescuento(refs: CrearDescuentoRefs, cliente?: { email?: string }) {
  const { data, commit } = useAppData();
  const { dNombreRef, dCaducidadRef, dPatenteRef } = refs;
  const [dValorTexto, setDValorTexto] = useState("");
  const [dTipoValor, setDTipoValor] = useState<"monto" | "porcentaje">("monto");
  const [dAbierto, setDAbierto] = useState(false);
  const [dSoloNuevos, setDSoloNuevos] = useState(false);
  const [dUnUsoPorPatente, setDUnUsoPorPatente] = useState(false);
  const [dCanal, setDCanal] = useState<CanalCupon>("ambos");
  const [dValidoDesde, setDValidoDesde] = useState("");
  const [dDiasSemana, setDDiasSemana] = useState<number[]>([]);
  // Por qué se emite: viaja en `creadoPor` como "Administrador · motivo",
  // igual que en useGenerarCupones (ver origenCupon).
  const [dMotivo, setDMotivo] = useState("");
  const [dCorreo, setDCorreo] = useState("");
  const [errDescuento, setErrDescuento] = useState<{ msg: string; ok: boolean } | null>(null);

  const crearDescuento = async () => {
    const nombreLote = dNombreRef.current?.value.trim() || "";
    const valor = Number(dValorTexto || 0);
    const fechaCaducidad = dCaducidadRef.current?.value || "";
    const textoPatentes = dAbierto ? "" : dPatenteRef.current?.value || "";
    // "AB 1234" es una patente escrita con espacio, no dos.
    const patentes = isValidPatente(normPlate(textoPatentes)) ? [normPlate(textoPatentes)] : parsearPatentes(textoPatentes);
    if (!nombreLote || !valor || valor <= 0 || !fechaCaducidad) {
      setErrDescuento({ msg: "Completa nombre, valor y fecha de caducidad", ok: false });
      return;
    }
    const motivoLimpio = dMotivo.trim().replace(/\s+/g, " ");
    if (!motivoLimpio) {
      setErrDescuento({ msg: "Indica el motivo por el que se crea el descuento", ok: false });
      return;
    }
    if (dTipoValor === "porcentaje" && valor > 100) {
      setErrDescuento({ msg: "El porcentaje no puede ser mayor a 100", ok: false });
      return;
    }
    if (dValidoDesde && dValidoDesde > fechaCaducidad) {
      setErrDescuento({ msg: "\"Válido desde\" no puede ser después de \"válido hasta\"", ok: false });
      return;
    }
    const invalida = patentes.find((p) => !isValidPatente(p));
    if (!dAbierto && (!patentes.length || invalida)) {
      setErrDescuento({ msg: invalida ? `${invalida}: ${PATENTE_FORMATO_MSG}` : PATENTE_FORMATO_MSG, ok: false });
      return;
    }
    const correo = leerCorreoCuenta(cliente ? cliente.email : dCorreo, !!cliente);
    if (!correo.ok) {
      setErrDescuento({ msg: correo.error, ok: false });
      return;
    }

    const existentes = new Set(data.cupones.map((c) => c.codigo));
    const codigo = generarCodigoCupon(existentes);
    const nuevo: Cupon = {
      id: uid(),
      codigo,
      nombreLote,
      valor,
      numeroLote: 1,
      totalLote: 1,
      fechaCaducidad: new Date(fechaCaducidad + "T23:59:59").toISOString(),
      usado: false,
      creadoEn: new Date().toISOString(),
      creadoPor: `Administrador · ${motivoLimpio}`,
      tipo: "descuento",
      esPorcentaje: dTipoValor === "porcentaje",
      patenteAsignada: patentes.length === 1 ? patentes[0] : undefined,
      patentesAutorizadas: patentes.length > 1 ? patentes : undefined,
      soloClientesNuevos: dSoloNuevos,
      canal: dCanal,
      // Un código atado a UNA patente ya es de un uso: la regla solo tiene
      // sentido en uno abierto (ver el checkbox en CrearDescuentoForm).
      unUsoPorPatente: dAbierto && dUnUsoPorPatente,
      validoDesde: dValidoDesde ? inicioDelDiaSantiago(dValidoDesde) : undefined,
      diasSemana: dDiasSemana.length && dDiasSemana.length < 7 ? dDiasSemana : undefined,
      email: correo.email,
    };

    const ok = await commit({ cupones: [nuevo, ...data.cupones] });
    if (!ok) {
      setErrDescuento({ msg: "No se pudo crear el descuento (sin conexión). Intenta de nuevo.", ok: false });
      return;
    }
    setErrDescuento({
      msg:
        `Descuento "${nombreLote}" creado — código ${codigo}${dAbierto ? " (abierto, cualquier patente)" : ` para ${patentes.join(", ")}`}` +
        (correo.email ? ` · en la cuenta de ${correo.email}` : "") +
        (nuevo.unUsoPorPatente ? " · un uso por patente" : "") +
        (dSoloNuevos ? " · solo clientes nuevos" : "") +
        (dCanal === "ambos" ? "" : dCanal === "web" ? " · solo web" : " · solo local"),
      ok: true,
    });
    if (dNombreRef.current) dNombreRef.current.value = "";
    setDValorTexto("");
    if (dCaducidadRef.current) dCaducidadRef.current.value = "";
    if (dPatenteRef.current) dPatenteRef.current.value = "";
    setDTipoValor("monto");
    setDAbierto(false);
    setDSoloNuevos(false);
    setDUnUsoPorPatente(false);
    setDCanal("ambos");
    setDValidoDesde("");
    setDDiasSemana([]);
    setDMotivo("");
    setDCorreo("");
  };

  return {
    dValorTexto,
    setDValorTexto,
    dTipoValor,
    setDTipoValor,
    dAbierto,
    setDAbierto,
    dSoloNuevos,
    setDSoloNuevos,
    dUnUsoPorPatente,
    setDUnUsoPorPatente,
    dCanal,
    setDCanal,
    dValidoDesde,
    setDValidoDesde,
    dDiasSemana,
    setDDiasSemana,
    dMotivo,
    setDMotivo,
    dCorreo,
    setDCorreo,
    /** Desde la ficha el correo es el del cliente: no se pide. */
    dPideCorreo: !cliente,
    errDescuento,
    crearDescuento,
  };
}
