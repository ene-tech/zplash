"use client";

import { useState, type RefObject } from "react";
import { useAppData } from "@/context/AppContext";
import { PATENTE_FORMATO_MSG, RUT_FORMATO_MSG, fmtCLP, formatRut, generarCodigoCupon, inicioDelDiaSantiago, isValidPatente, isValidRut, parsearPatentes, uid } from "@/lib/helpers";
import type { Cupon, Empresa, Venta } from "@/types";
import { leerCorreoCuenta } from "./correoCuenta";

type GenerarCuponesRefs = {
  nombreRef: RefObject<HTMLInputElement | null>;
  cantidadRef: RefObject<HTMLInputElement | null>;
  caducidadRef: RefObject<HTMLInputElement | null>;
  razonSocialRef: RefObject<HTMLInputElement | null>;
  rutRef: RefObject<HTMLInputElement | null>;
  direccionRef: RefObject<HTMLInputElement | null>;
  giroRef: RefObject<HTMLInputElement | null>;
};

// Genera un lote de cupones "vale" (entrada gratis o prepagada) para vender
// a una empresa: el valor total del lote (si corresponde) se registra como
// una única Venta en el cierre de caja de hoy, y cada cupón se canjea
// después por separado desde el perfil operador.
//
// `cliente` (atajo desde la ficha, ver ClienteInfoModal): deja el lote anotado
// a su patente y correo, para que aparezca en su ficha y en "Mis tickets y
// cupones" aunque quede abierto a cualquier patente — en un "vale"
// `patenteAsignada` no restringe el canje, eso lo decide `patentesAutorizadas`.
export function useGenerarCupones(refs: GenerarCuponesRefs, cliente?: { patente: string; email?: string }) {
  const { data, commit } = useAppData();
  const { nombreRef, cantidadRef, caducidadRef, razonSocialRef, rutRef, direccionRef, giroRef } = refs;
  const [valorTexto, setValorTexto] = useState("");
  const [tipoDoc, setTipoDoc] = useState<"Boleta" | "Factura">("Boleta");
  const [hayValor, setHayValor] = useState(false);
  const [metodoPago, setMetodoPago] = useState<"efectivo" | "tarjeta" | "transferencia" | "orden_compra" | null>(null);
  const [numeroOrdenCompra, setNumeroOrdenCompra] = useState("");
  const [estadoTransferencia, setEstadoTransferencia] = useState<"pagado" | "pendiente" | null>(null);
  const [err, setErr] = useState<{ msg: string; ok: boolean } | null>(null);
  const [patentesAbierto, setPatentesAbierto] = useState(true);
  const [patentesTexto, setPatentesTexto] = useState("");
  const [unCuponPorPatente, setUnCuponPorPatente] = useState(false);
  const [validoDesde, setValidoDesde] = useState("");
  const [diasSemana, setDiasSemana] = useState<number[]>([]);
  // Cuenta que recibe el lote en "Mis tickets y cupones" (opcional).
  const [correo, setCorreo] = useState("");

  // El RUT manda: al salir del campo se busca en la ficha de Empresas; si ya
  // existe una con ese RUT se traen sus datos en vez de tipearlos de nuevo.
  // Si no existe, generar() la crea a través del mismo formulario de Empresas.
  const onRutBlur = () => {
    const rutRaw = rutRef.current?.value.trim() || "";
    if (!isValidRut(rutRaw)) return;
    const rutFormateado = formatRut(rutRaw);
    if (rutRef.current) rutRef.current.value = rutFormateado;
    const empresa = data.empresas.find((e) => formatRut(e.rut) === rutFormateado);
    if (!empresa) return;
    if (razonSocialRef.current) razonSocialRef.current.value = empresa.razonSocial;
    if (direccionRef.current) direccionRef.current.value = empresa.direccion || "";
    if (giroRef.current) giroRef.current.value = empresa.giro || "";
  };

  // Devuelve los cupones emitidos (o null si no se emitió nada) para que la
  // ficha se los mande al cliente apenas salen.
  const generar = async (): Promise<Cupon[] | null> => {
    const nombreLote = nombreRef.current?.value.trim() || "";
    const cantidad = Number(cantidadRef.current?.value || 0);
    const valorTotal = Number(valorTexto || 0);
    const fechaCaducidad = caducidadRef.current?.value || "";
    if (!nombreLote || !cantidad || cantidad < 1 || !fechaCaducidad) {
      setErr({ msg: "Completa nombre, cantidad y fecha de caducidad", ok: false });
      return null;
    }
    const correoCuenta = leerCorreoCuenta(cliente ? cliente.email : correo, !!cliente);
    if (!correoCuenta.ok) {
      setErr({ msg: correoCuenta.error, ok: false });
      return null;
    }
    if (validoDesde && validoDesde > fechaCaducidad) {
      setErr({ msg: "\"Válido desde\" no puede ser después de la fecha de caducidad", ok: false });
      return null;
    }
    if (cantidad > 500) {
      setErr({ msg: "Máximo 500 cupones por lote", ok: false });
      return null;
    }
    if (valorTotal > 0 && tipoDoc === "Factura") {
      const razonSocial = razonSocialRef.current?.value.trim();
      const rut = rutRef.current?.value.trim();
      const direccion = direccionRef.current?.value.trim();
      const giro = giroRef.current?.value.trim();
      if (!razonSocial || !rut || !direccion || !giro) {
        setErr({ msg: "Completa Razón Social, RUT, Dirección y Giro para la factura", ok: false });
        return null;
      }
      if (!isValidRut(rut)) {
        setErr({ msg: RUT_FORMATO_MSG, ok: false });
        return null;
      }
    }
    if (valorTotal > 0 && !metodoPago) {
      setErr({ msg: "Selecciona la forma de pago", ok: false });
      return null;
    }
    const ordenCompra = metodoPago === "orden_compra" ? numeroOrdenCompra.trim() : "";
    if (valorTotal > 0 && metodoPago === "orden_compra" && !ordenCompra) {
      setErr({ msg: "Ingresa la referencia (N° de la orden de compra)", ok: false });
      return null;
    }
    if (valorTotal > 0 && metodoPago === "transferencia" && !estadoTransferencia) {
      setErr({ msg: "Indica si la transferencia está pagada o por pagar", ok: false });
      return null;
    }

    const razonSocial = tipoDoc === "Factura" ? razonSocialRef.current?.value.trim() || "" : "";
    const rut = tipoDoc === "Factura" ? formatRut(rutRef.current?.value.trim() || "") : "";
    const direccion = tipoDoc === "Factura" ? direccionRef.current?.value.trim() || "" : "";
    const giro = tipoDoc === "Factura" ? giroRef.current?.value.trim() || "" : "";
    const patentesAutorizadas = patentesAbierto ? undefined : parsearPatentes(patentesTexto);
    if (patentesAutorizadas) {
      const invalida = patentesAutorizadas.find((p) => !isValidPatente(p));
      if (invalida) {
        setErr({ msg: `Patente inválida: ${invalida}. ${PATENTE_FORMATO_MSG}`, ok: false });
        return null;
      }
      // Con las dos reglas juntas el lote se queda sin canjes posibles apenas
      // cada patente autorizada use el suyo: se avisa acá en vez de generar
      // cupones que nadie va a poder canjear.
      if (unCuponPorPatente && patentesAutorizadas.length < cantidad) {
        setErr({
          msg: `Con un cupón por patente necesitas al menos ${cantidad} patentes autorizadas (hay ${patentesAutorizadas.length}): el resto del lote quedaría sin poder canjearse`,
          ok: false,
        });
        return null;
      }
    }

    const valorPorCupon = Math.round(valorTotal / cantidad);
    const existentes = new Set(data.cupones.map((c) => c.codigo));
    const nuevos: Cupon[] = [];
    for (let i = 0; i < cantidad; i++) {
      const codigo = generarCodigoCupon(existentes);
      existentes.add(codigo);
      nuevos.push({
        id: "cup" + Date.now() + i + Math.floor(Math.random() * 1000),
        codigo,
        nombreLote,
        valor: valorPorCupon,
        numeroLote: i + 1,
        totalLote: cantidad,
        fechaCaducidad: new Date(fechaCaducidad + "T23:59:59").toISOString(),
        usado: false,
        creadoEn: new Date().toISOString(),
        creadoPor: "Administrador",
        tipo: "vale",
        rut: rut || undefined,
        patentesAutorizadas: patentesAutorizadas?.length ? patentesAutorizadas : undefined,
        unCuponPorPatente,
        patenteAsignada: cliente?.patente || undefined,
        email: correoCuenta.email,
        validoDesde: validoDesde ? inicioDelDiaSantiago(validoDesde) : undefined,
        diasSemana: diasSemana.length && diasSemana.length < 7 ? diasSemana : undefined,
      });
    }

    let ventas = data.ventas;
    if (valorTotal > 0) {
      const venta: Venta = {
        id: "v" + Date.now(),
        clienteId: "",
        patente: "",
        nombre: `Venta Empresa · ${nombreLote}`,
        plan: "",
        precio: valorTotal,
        tipo: "Cupón Venta Empresa",
        fecha: new Date().toISOString(),
        // La factura detalla cuántos tickets se compraron (ver nombreItem en @/lib/simplefactura).
        cantidadItems: cantidad,
        creadoPor: "Administrador",
        tipoDocumento: tipoDoc,
        razonSocial,
        rut,
        direccion,
        giro,
        metodoPago: metodoPago || undefined,
        // La orden de compra se factura ahora y se cobra después: queda en
        // Cuentas por Cobrar hasta que alguien la marque pagada.
        estadoPago:
          metodoPago === "orden_compra" ? "pendiente" : metodoPago === "transferencia" ? estadoTransferencia || undefined : "pagado",
        ordenCompra: ordenCompra || undefined,
      };
      ventas = [venta, ...ventas];
    }

    // El RUT manda: si es Factura y ese RUT no pertenece a ninguna empresa ya
    // registrada, se crea una nueva en Empresas (sin contacto asignado, igual
    // que al crearla manualmente desde esa pestaña).
    let nuevaEmpresa: Empresa | undefined;
    if (tipoDoc === "Factura" && rut && !data.empresas.some((e) => formatRut(e.rut) === rut)) {
      nuevaEmpresa = {
        id: uid(),
        razonSocial,
        rut,
        giro,
        direccion,
        creadoEn: new Date().toISOString(),
        creadoPor: "Administrador",
      };
    }

    const ok = await commit({
      cupones: [...nuevos, ...data.cupones],
      ventas,
      ...(nuevaEmpresa ? { empresas: [...data.empresas, nuevaEmpresa] } : {}),
    });
    if (!ok) {
      setErr({ msg: "No se pudieron generar los cupones (sin conexión). Intenta de nuevo.", ok: false });
      return null;
    }
    setErr({
      msg:
        `${cantidad} cupones generados para "${nombreLote}"` +
        (unCuponPorPatente ? " (un cupón por patente)" : "") +
        (correoCuenta.email ? ` · en la cuenta de ${correoCuenta.email}` : "") +
        (valorTotal > 0 ? ` — se registró ${fmtCLP(valorTotal)} en el cierre de caja de hoy` : ""),
      ok: true,
    });
    if (nombreRef.current) nombreRef.current.value = "";
    if (cantidadRef.current) cantidadRef.current.value = "";
    setValorTexto("");
    if (caducidadRef.current) caducidadRef.current.value = "";
    if (razonSocialRef.current) razonSocialRef.current.value = "";
    if (rutRef.current) rutRef.current.value = "";
    if (direccionRef.current) direccionRef.current.value = "";
    if (giroRef.current) giroRef.current.value = "";
    setPatentesAbierto(true);
    setPatentesTexto("");
    setUnCuponPorPatente(false);
    setValidoDesde("");
    setDiasSemana([]);
    setCorreo("");
    setTipoDoc("Boleta");
    setHayValor(false);
    setMetodoPago(null);
    setNumeroOrdenCompra("");
    setEstadoTransferencia(null);
    return nuevos;
  };

  return {
    valorTexto,
    setValorTexto,
    tipoDoc,
    setTipoDoc,
    hayValor,
    setHayValor,
    metodoPago,
    setMetodoPago,
    numeroOrdenCompra,
    setNumeroOrdenCompra,
    estadoTransferencia,
    setEstadoTransferencia,
    err,
    patentesAbierto,
    setPatentesAbierto,
    patentesTexto,
    setPatentesTexto,
    unCuponPorPatente,
    setUnCuponPorPatente,
    validoDesde,
    setValidoDesde,
    diasSemana,
    setDiasSemana,
    correo,
    setCorreo,
    /** Desde la ficha el correo es el del cliente: no se pide. */
    pideCorreo: !cliente,
    onRutBlur,
    generar,
  };
}
