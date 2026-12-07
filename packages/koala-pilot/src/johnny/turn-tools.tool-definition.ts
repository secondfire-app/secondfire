import type { ConnectorTool } from "@rakazo/adapter-kit";
import * as z from "zod";

export const johnnyCallInput = z
  .object({
    problem: z.enum(["rifiuto", "errore", "funzione_non_disponibile"]),
  })
  .strict();

export const johnnyCallTool: ConnectorTool = {
  name: "call_johnny",
  label: "Chiama Johnny",
  description:
    "Chiede alla regia di diagnosticare un errore, un rifiuto o una funzione di Koala indisponibile. Invia solo la categoria del problema. La risposta arriva nella chat.",
  readOnly: false,
  inputSchema: z.toJSONSchema(johnnyCallInput),
};
