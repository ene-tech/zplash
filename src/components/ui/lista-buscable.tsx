"use client"

import * as React from "react"
import { Combobox } from "@base-ui/react/combobox"
import { CheckIcon, SearchIcon } from "lucide-react"

import { calzaBusqueda } from "@/lib/helpers/buscarEnLista"

// Motor común de todos los desplegables de la app: lo usan ui/desplegable
// (reemplazo de <select>) y ui/select. Acá viven el buscador y la lista.

export interface OpcionLista {
  value: string
  label: string
  disabled?: boolean
}

export interface GrupoLista {
  titulo?: string
  items: OpcionLista[]
}

// Tope de filas dibujadas a la vez: hay listas con miles de clientes y
// celulares lentos en el mesón. La búsqueda recorre siempre la lista completa.
const MAXIMO_VISIBLE = 200

/** Texto plano de los hijos de una opción (para buscar y para mostrar la elegida). */
export function textoDe(nodo: React.ReactNode): string {
  if (typeof nodo === "string" || typeof nodo === "number") return String(nodo)
  if (Array.isArray(nodo)) return nodo.map(textoDe).join("")
  if (React.isValidElement<{ children?: React.ReactNode }>(nodo)) return textoDe(nodo.props.children)
  return ""
}

/** Agrega una opción suelta: va al último grupo sin título, o abre uno. */
export function agregarSuelta(grupos: GrupoLista[], opcion: OpcionLista) {
  const ultimo = grupos[grupos.length - 1]
  if (ultimo && ultimo.titulo === undefined) ultimo.items.push(opcion)
  else grupos.push({ items: [opcion] })
}

export function buscarOpcion(grupos: GrupoLista[], value: string | null | undefined) {
  if (value == null) return undefined
  for (const g of grupos) {
    const o = g.items.find((i) => i.value === value)
    if (o) return o
  }
  return undefined
}

const filtrar = (opcion: OpcionLista, busqueda: string) => calzaBusqueda(opcion.label, busqueda)
const mismaOpcion = (a: OpcionLista, b: OpcionLista) => a.value === b.value

export function RaizBuscable({
  grupos,
  value,
  onElegir,
  disabled,
  name,
  inputRef,
  children,
}: {
  grupos: GrupoLista[]
  value: string | null | undefined
  onElegir: (value: string) => void
  disabled?: boolean
  name?: string
  inputRef?: React.Ref<HTMLInputElement>
  children: React.ReactNode
}) {
  // Los grupos se rearman en cada render a partir de los hijos; la lista solo
  // cambia de identidad cuando cambia de verdad.
  const clave = JSON.stringify(grupos)
  const items = React.useMemo(() => JSON.parse(clave) as GrupoLista[], [clave])
  const elegida = React.useMemo(() => buscarOpcion(items, value) ?? null, [items, value])

  return (
    <Combobox.Root<OpcionLista>
      items={items}
      value={elegida}
      onValueChange={(o) => {
        // Igual que un <select>: no avisa si se elige lo que ya estaba.
        // Tampoco acepta una opción bloqueada: con la lista cerrada, Base UI elige
        // por la letra tecleada sin mirar si está deshabilitada.
        if (o && !o.disabled && o.value !== value) onElegir(o.value)
      }}
      isItemEqualToValue={mismaOpcion}
      filter={filtrar}
      limit={MAXIMO_VISIBLE}
      autoHighlight
      disabled={disabled}
      name={name}
      inputRef={inputRef}
    >
      {children}
    </Combobox.Root>
  )
}

export function ListaBuscable({
  total,
  finalFocus,
}: {
  total: number
  finalFocus?: Combobox.Popup.Props["finalFocus"]
}) {
  return (
    <Combobox.Portal>
      <Combobox.Positioner side="bottom" align="start" sideOffset={4} className="isolate z-[65]">
        <Combobox.Popup
          data-slot="select-content"
          finalFocus={finalFocus}
          className="flex max-h-[min(22rem,var(--available-height))] w-max max-w-(--available-width) min-w-[max(var(--anchor-width),12rem)] origin-(--transform-origin) flex-col overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-[var(--shadow-elevated)] ring-1 ring-foreground/10 outline-none duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
        >
          <div className="flex shrink-0 items-center gap-2 border-b border-border px-2.5">
            <SearchIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            {/* 16 px en el celular: con menos, el iPhone hace zoom al enfocar. */}
            <Combobox.Input
              placeholder="Buscar…"
              aria-label="Buscar en la lista"
              className="h-10 w-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted-foreground md:h-9 md:text-sm"
            />
          </div>
          <Combobox.Empty className="px-3 py-4 text-center text-sm text-muted-foreground empty:hidden">Sin resultados</Combobox.Empty>
          <Combobox.List className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1 data-empty:hidden">
            {(grupo: GrupoLista, i: number) => (
              <Combobox.Group key={`${grupo.titulo ?? ""}-${i}`} items={grupo.items}>
                {grupo.titulo && (
                  <Combobox.GroupLabel className="px-2 pt-2 pb-1 text-xs text-muted-foreground">{grupo.titulo}</Combobox.GroupLabel>
                )}
                <Combobox.Collection>
                  {(o: OpcionLista) => (
                    <Combobox.Item
                      key={o.value}
                      value={o}
                      disabled={o.disabled}
                      data-slot="select-item"
                      className="relative flex w-full cursor-default items-center rounded-md py-2 pr-8 pl-2 text-left text-sm outline-none select-none data-disabled:pointer-events-none data-disabled:opacity-50 data-highlighted:bg-accent data-highlighted:text-accent-foreground md:py-1.5"
                    >
                      <span className="min-w-0 break-words">{o.label}</span>
                      <Combobox.ItemIndicator className="absolute right-2 flex size-4 items-center justify-center">
                        <CheckIcon className="size-4" />
                      </Combobox.ItemIndicator>
                    </Combobox.Item>
                  )}
                </Combobox.Collection>
              </Combobox.Group>
            )}
          </Combobox.List>
          {total > MAXIMO_VISIBLE && (
            <p className="shrink-0 border-t border-border px-3 py-2 text-xs text-muted-foreground">
              Son {total.toLocaleString("es-CL")} opciones: escribe para encontrar la tuya.
            </p>
          )}
        </Combobox.Popup>
      </Combobox.Positioner>
    </Combobox.Portal>
  )
}
