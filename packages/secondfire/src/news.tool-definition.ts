import type { ConnectorTool } from "@secondfire/adapter-kit";

export const readNewsTool: ConnectorTool = {
  name: "read_news",
  description:
    "Read the latest Secondfire announcements published by this installation’s operator.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  readOnly: true,
};
