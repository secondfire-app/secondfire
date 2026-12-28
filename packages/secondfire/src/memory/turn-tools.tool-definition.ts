import type { ConnectorTool } from "@secondfire/adapter-kit";
import * as z from "zod";

export const searchMemoryTool = "cerca_memoria";
export const openSourceTool = "apri_fonte";

export const memorySearchInput = z.object({ domanda: z.string().trim().min(1).max(500) }).strict();
export const memoryOpenInput = z.object({ fonte: z.uuid() }).strict();

export const memoryTurnTools: ConnectorTool[] = [
  {
    name: searchMemoryTool,
    label: "Cerca nella memoria",
    description:
      "Cerca le parole della domanda nelle fonti accessibili in questo turno. Restituisce titoli, estratti e riferimenti per apri_fonte.",
    readOnly: true,
    inputSchema: z.toJSONSchema(memorySearchInput),
  },
  {
    name: openSourceTool,
    label: "Apri fonte",
    description:
      "Legge il testo di una fonte trovata da cerca_memoria nello stesso turno. Copia il valore di fonte dal risultato.",
    readOnly: true,
    inputSchema: z.toJSONSchema(memoryOpenInput),
  },
];
