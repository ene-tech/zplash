"use client";

import { useSyncExternalStore, type ComponentProps } from "react";
import Link from "next/link";
import { enAppNativa } from "@/lib/appNativa";

const sinCambios = () => () => {};

/** Link a la portada. En la app nativa el inicio es Mi Cuenta: la portada es
 * de la web, sin la barra de pestañas ni cómo volver. */
export default function EnlaceInicio(props: Omit<ComponentProps<typeof Link>, "href">) {
  const nativa = useSyncExternalStore(sinCambios, enAppNativa, () => false);
  return <Link {...props} href={nativa ? "/cliente" : "/"} />;
}
