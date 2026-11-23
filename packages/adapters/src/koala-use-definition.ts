import type { ConnectorTool } from "@rakazo/adapter-kit";
import { BOT_MEMORY_MAX_BYTES } from "@rakazo/contracts";

/** Clone only the changed definition: the global registry also serves other companies. */
export function koalaUseCompanyDefinitions(tools: ConnectorTool[], shared = true) {
  if (shared) return tools;
  return tools
    .filter((tool) => tool.name !== "koala_make_common")
    .map((tool) => {
      if (tool.name !== "remember") return tool;
      const schema = tool.inputSchema as { properties: Record<string, unknown> };
      const { content, old_text } = schema.properties;
      return {
        ...tool,
        description: `Save one short fact to your memory, one call per fact: one line, today's date first. If it updates a fact already saved (a new price, a changed decision), replace that entry with old_text instead of adding another; old_text with empty content drops it. Holds ${BOT_MEMORY_MAX_BYTES / 1024} KB.`,
        inputSchema: { ...schema, properties: { content, old_text } },
      };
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
