"use client";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import Patente from "@/components/cliente/Patente";
import { AgregarPatente } from "./AgregarPatente";

/** Ventana al entrar a Comprar en la app: primero para qué auto es (pedido del
 * dueño, 20-dic-2026). Cerrarla sin elegir deja la que esté marcada arriba, en
 * .app-elegir, donde también se cambia después. */
export function ElegirPatenteCompra({
  abierta,
  vehiculos,
  onElegir,
  onAbierto,
  onAgregada,
  onCerrar,
}: {
  abierta: boolean;
  // El alias ("Camioneta de Pedro") va bajo la placa: con flota es lo que
  // dice de quién es cada una.
  vehiculos: { patente: string; alias: string | null }[];
  onElegir: (patente: string) => void;
  onAbierto: () => void;
  onAgregada: (patente: string) => void;
  onCerrar: () => void;
}) {
  return (
    <Dialog open={abierta} onOpenChange={(open) => !open && onCerrar()}>
      <DialogContent className="app-ventana-patente">
        <DialogTitle>Selecciona la patente para la cual es el lavado</DialogTitle>
        <div className="app-elegir">
          {vehiculos.map((v) => (
            <button key={v.patente} type="button" onClick={() => onElegir(v.patente)}>
              <Patente patente={v.patente} />
              {v.alias && <small>{v.alias}</small>}
            </button>
          ))}
          <button type="button" onClick={onAbierto}>
            <span className="patente-cl abierto">ABIERTO</span>
            <small>Para cualquier auto</small>
          </button>
          <AgregarPatente atajo onAgregado={onAgregada} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
