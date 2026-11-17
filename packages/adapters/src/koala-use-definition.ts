import type { ConnectorTool } from "@rakazo/adapter-kit";

/** Clone only the changed definition: the global registry also serves other companies. */
export function koalaUseCompanyDefinitions(tools: ConnectorTool[], shared = true) {
  if (shared) return tools;
  return tools
    .filter((tool) => tool.name !== "koala_make_common")
    .map((tool) => {
      if (tool.name !== "remember") return tool;
      const schema = tool.inputSchema as { properties: Record<string, unknown> };
      const { make_common: _removed, ...properties } = schema.properties;
      return { ...tool, inputSchema: { ...schema, properties } };
    });
}

export const koalaUsePromotionDefinition: ConnectorTool = {
  name: "koala_make_common",
  description:
    "Make an existing scratchpad item, ticket or comment common to the agent. Publishing a private item always asks the person and shows the exact content first. A comment on a private ticket asks once for both; other comments stay private. Without yes nothing changes.",
  inputSchema: {
    type: "object",
    properties: {
      kind: { type: "string", enum: ["scratchpad", "ticket", "comment"] },
      id: {
        type: "string",
        description: "The saved item's id, returned by its save or read tool.",
      },
    },
    required: ["kind", "id"],
  },
};
