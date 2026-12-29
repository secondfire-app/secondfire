import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import type { ConnectorTool } from "@secondfire/adapter-kit";
import { gmailSendFields } from "../mcp/secondfire-gmail-send.js"; // SECONDFIRE: gmail-send
import { composioMcpToolFields } from "../providers/integration/composio/composio-batch.js";
import { executorApprovalFields } from "../providers/integration/executor/executor-approval.js";
import { mcpAppFields } from "../runs/tools/freefall/mandatory-actions.js"; // SECONDFIRE: command-lab
import { mcpOutgoingDraft } from "./mcp-outgoing-draft.js";

/** Combine protocol hints with metadata contributed by the integration adapters. */
export function mcpToolFields(
  tool: Tool,
  endpoint?: string | null,
  options?: {
    peer?: string;
    serverName?: string;
    approval?: Parameters<typeof executorApprovalFields>[2];
  },
): Pick<ConnectorTool, "inputSchema" | "readOnly" | "batch" | "outgoingDraft"> {
  const composio = composioMcpToolFields(tool.name, endpoint);
  const outgoingDraft = composio.outgoingDraft ?? mcpOutgoingDraft(tool, endpoint, options);
  return {
    inputSchema: tool.inputSchema,
    readOnly: tool.annotations?.destructiveHint ? false : tool.annotations?.readOnlyHint,
    ...composio,
    ...(outgoingDraft ? { outgoingDraft } : {}),
    ...executorApprovalFields(options?.peer, tool, options?.approval),
    ...gmailSendFields(endpoint, tool.name), // SECONDFIRE: gmail-send
    ...mcpAppFields(endpoint), // SECONDFIRE: command-lab
  };
}
