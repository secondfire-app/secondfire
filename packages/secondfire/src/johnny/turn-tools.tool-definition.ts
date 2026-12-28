import type { ConnectorTool } from "@secondfire/adapter-kit";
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
    "Ask support to diagnose an error, a refusal or an unavailable Secondfire feature. Send only the problem category. The reply appears in chat.",
  readOnly: false,
  inputSchema: z.toJSONSchema(johnnyCallInput),
};
