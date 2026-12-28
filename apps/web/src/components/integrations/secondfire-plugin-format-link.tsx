import { BUILD_A_PLUGIN_DOCS_URL } from "@secondfire/core";
import type { ReactNode } from "react";

export function SecondfirePluginFormatLink({ children }: { children?: ReactNode }) {
  if (import.meta.env.SECONDFIRE_PILOT ?? import.meta.env.KOALA_PILOT) return null;
  return (
    <a href={BUILD_A_PLUGIN_DOCS_URL} target="_blank" rel="noreferrer" className="underline">
      {children}
    </a>
  );
}
