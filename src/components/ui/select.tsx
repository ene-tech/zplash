"use client"

import * as React from "react"
import { Combobox } from "@base-ui/react/combobox"
import { ChevronDownIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import {
  agregarSuelta,
  buscarOpcion,
  ListaBuscable,
  RaizBuscable,
  textoDe,
  type GrupoLista,
} from "@/components/ui/lista-buscable"

// Misma forma de uso que el Select de shadcn, pero con buscador: Select lee los
// SelectItem que tiene adentro y la lista la dibuja ui/lista-buscable. Por eso
// los SelectItem tienen que ir escritos directo dentro de SelectContent, no
// envueltos en otro componente.

const SelectContexto = React.createContext<{ etiqueta?: string; total: number }>({ total: 0 })

type PropsItem = { value: string; disabled?: boolean; children?: React.ReactNode }

function SelectItem(props: PropsItem) {
  void props
  return null
}

function SelectLabel(props: { children?: React.ReactNode }) {
  void props
  return null
}

function SelectGroup(props: { children?: React.ReactNode }) {
  void props
  return null
}

function leerItems(children: React.ReactNode): GrupoLista[] {
  const grupos: GrupoLista[] = []

  function recorrer(nodos: React.ReactNode, grupo?: GrupoLista) {
    React.Children.forEach(nodos, (n) => {
      if (!React.isValidElement<{ children?: React.ReactNode }>(n)) return
      if (n.type === SelectItem) {
        const { value, disabled, children: hijos } = n.props as PropsItem
        const opcion = { value, disabled, label: textoDe(hijos) }
        if (grupo) grupo.items.push(opcion)
        else agregarSuelta(grupos, opcion)
      } else if (n.type === SelectGroup) {
        const nuevo: GrupoLista = { titulo: "", items: [] }
        recorrer(n.props.children, nuevo)
        if (nuevo.items.length > 0) grupos.push(nuevo)
      } else if (n.type === SelectLabel) {
        if (grupo) grupo.titulo = textoDe(n.props.children)
      } else {
        recorrer(n.props.children, grupo)
      }
    })
  }
  recorrer(children)
  return grupos
}

function Select({
  value,
  onValueChange,
  disabled,
  items,
  children,
}: {
  value: string | null | undefined
  onValueChange: (value: string | null) => void
  disabled?: boolean
  /** Etiquetas por valor, para mostrar un valor que no está entre los SelectItem. */
  items?: Record<string, string>
  children: React.ReactNode
}) {
  const grupos = leerItems(children)
  const etiqueta = buscarOpcion(grupos, value)?.label ?? (value ? (items?.[value] ?? value) : undefined)
  const total = grupos.reduce((n, g) => n + g.items.length, 0)
  const contexto = React.useMemo(() => ({ etiqueta, total }), [etiqueta, total])

  return (
    <SelectContexto.Provider value={contexto}>
      <RaizBuscable grupos={grupos} value={value} onElegir={onValueChange} disabled={disabled}>
        {children}
      </RaizBuscable>
    </SelectContexto.Provider>
  )
}

function SelectValue({ className, placeholder }: { className?: string; placeholder?: string }) {
  const { etiqueta } = React.useContext(SelectContexto)
  return (
    <span data-slot="select-value" className={cn("flex min-w-0 flex-1 text-left", etiqueta === undefined && "text-muted-foreground", className)}>
      <span className="truncate">{etiqueta ?? placeholder}</span>
    </span>
  )
}

function SelectTrigger({
  className,
  size = "default",
  children,
  ...props
}: Combobox.Trigger.Props & {
  size?: "sm" | "default"
}) {
  return (
    <Combobox.Trigger
      data-slot="select-trigger"
      data-size={size}
      className={cn(
        "flex w-fit max-w-full min-w-0 items-center justify-between gap-1.5 rounded-lg border border-input bg-transparent py-2 pr-2 pl-2.5 text-sm whitespace-nowrap transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-[size=default]:h-8 data-[size=sm]:h-7 data-[size=sm]:rounded-[min(var(--radius-md),10px)] dark:bg-input/30 dark:hover:bg-input/50 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    >
      {children}
      <ChevronDownIcon aria-hidden className="pointer-events-none size-4 text-muted-foreground" />
    </Combobox.Trigger>
  )
}

/** Los hijos son solo la declaración de las opciones: los lee Select. */
function SelectContent(props: { children?: React.ReactNode }) {
  void props.children
  const { total } = React.useContext(SelectContexto)
  return <ListaBuscable total={total} />
}

export { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue }
