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

type PropsOpcion = { value?: string | number; disabled?: boolean; label?: string; children?: React.ReactNode }

/** Lee los <option>/<optgroup> hijos. El `<option value="" disabled>` no es una
 * opción de verdad sino el texto de "sin elegir". */
export function leerOpciones(children: React.ReactNode) {
  const grupos: GrupoLista[] = []
  let placeholder: string | undefined

  function recorrer(nodos: React.ReactNode, grupo?: GrupoLista) {
    React.Children.forEach(nodos, (n) => {
      if (!React.isValidElement<PropsOpcion>(n)) return
      if (n.type === React.Fragment) return recorrer(n.props.children, grupo)
      if (n.type === "optgroup") {
        const nuevo: GrupoLista = { titulo: n.props.label ?? "", items: [] }
        recorrer(n.props.children, nuevo)
        if (nuevo.items.length > 0) grupos.push(nuevo)
        return
      }
      if (n.type !== "option") return
      const label = textoDe(n.props.children)
      const value = String(n.props.value ?? label)
      if (value === "" && n.props.disabled) {
        placeholder = label
        return
      }
      const opcion = { value, label, disabled: n.props.disabled }
      if (grupo) grupo.items.push(opcion)
      else agregarSuelta(grupos, opcion)
    })
  }
  recorrer(children)
  return { grupos, placeholder }
}

/** Reemplazo directo de <select>, con buscador: mismos <option> y <optgroup>
 * adentro y mismo `onChange={(e) => … e.target.value}`. Usar siempre este en
 * vez del <select> del navegador, que no se puede filtrar. */
export default function Desplegable({
  value,
  defaultValue,
  onChange,
  children,
  className,
  disabled,
  name,
  ref,
  finalFocus,
  ...props
}: {
  value?: string | number
  defaultValue?: string | number
  onChange?: (e: { target: { value: string } }) => void
  children: React.ReactNode
  disabled?: boolean
  name?: string
  /** Apunta a un input oculto cuyo `.value` es la opción elegida. */
  ref?: React.Ref<HTMLInputElement>
  /** `false` si al elegir el foco tiene que quedar en otra parte (ej. un editor). */
  finalFocus?: boolean
} & Pick<React.ComponentProps<"button">, "id" | "className" | "style" | "title" | "aria-label">) {
  const { grupos, placeholder } = leerOpciones(children)
  // Sin value ni defaultValue parte en la primera, como el <select> nativo.
  const [interno, setInterno] = React.useState(() => String(defaultValue ?? grupos[0]?.items[0]?.value ?? ""))
  const actual = value === undefined ? interno : String(value)
  const elegida = buscarOpcion(grupos, actual)

  return (
    <RaizBuscable
      grupos={grupos}
      value={actual}
      onElegir={(v) => {
        setInterno(v)
        onChange?.({ target: { value: v } })
      }}
      disabled={disabled}
      name={name}
      inputRef={ref}
    >
      <Combobox.Trigger data-slot="desplegable" className={cn("desplegable", className)} {...props}>
        <span className="desplegable-texto">{elegida?.label ?? placeholder ?? "Selecciona…"}</span>
        <ChevronDownIcon aria-hidden className="size-4 shrink-0 opacity-60" />
      </Combobox.Trigger>
      <ListaBuscable total={grupos.reduce((n, g) => n + g.items.length, 0)} finalFocus={finalFocus} />
    </RaizBuscable>
  )
}
