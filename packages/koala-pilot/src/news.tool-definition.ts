import type { ConnectorTool } from "@rakazo/adapter-kit";

export const readNewsTool: ConnectorTool = {
  name: "read_news",
  description:
    "Leggi le Novità di Koala pubblicate dall’operatore. Restituisce le ultime voci della bacheca.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  readOnly: true,
};
