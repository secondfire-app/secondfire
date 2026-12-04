import type { ConnectorTool } from "@rakazo/adapter-kit";
import { FLEET_TOOL_NAMES, isSpaceRulesPath, SPACE_RULES_WRITE_ERROR } from "@rakazo/contracts";
import { koalaEmailDraftDefinition } from "../koala-access-email-definition.js";
import { koalaChatAgentDefinitions } from "../koala-chat-agents-tool.js";
import { koalaJohnnyCallDefinition } from "../koala-johnny-call-tool.js";
import { koalaJohnnyToolDefinitions } from "../koala-johnny-tools.js";
import { koalaMemoryNoteDefinition } from "../koala-memory-note-tool.js";
import { koalaMemoryToolDefinitions } from "../koala-memory-tools.js";
import { koalaNewsReadDefinition } from "../koala-news-tool.js";
import { koalaProjectDefinitions } from "../koala-projects-tool.js";
import { koalaSharedChatDefinition } from "../koala-shared-chat-tool.js";
import { koalaTeamDefinitions } from "../koala-teams-tool.js";
import { koalaUsePromotionDefinition } from "../koala-use-definition.js";
import { phoneAppUsageTool } from "../devices/tools/phone-app-usage.tool-definition.js";
import { meetingTranscriptTool } from "../meetings/meeting-chat.tool-definition.js";
import { personalCalendarTools } from "../personal-calendar/personal-calendar.tool-definition.js";
import { computerTools } from "./builtin-computer.tool-definition.js";
import { conversationTools } from "./builtin-conversation.tool-definition.js";
import { fleetTools } from "./builtin-fleet.tool-definition.js";
import { memoryTools } from "./builtin-memory.tool-definition.js";
import { serviceTools } from "./builtin-services.tool-definition.js";
import { workTools } from "./builtin-work.tool-definition.js";

export const DELEGATION_TOOL_NAMES = new Set<string>([
  "run_subagent",
  "spawn_bot",
  "archive_bot",
  "handoff_to_bot",
  "message_bot",
  ...FLEET_TOOL_NAMES,
]);

export const builtinAgentTools: ConnectorTool[] = [
  koalaUsePromotionDefinition,
  koalaEmailDraftDefinition,
  // Koala fork, Johnny: offered only to Johnny (see selectBuiltinToolsForRun).
  ...koalaJohnnyToolDefinitions,
  // Koala fork, Johnny: every agent may call Johnny (koala-johnny-call-tool.ts).
  koalaJohnnyCallDefinition,
  // Koala fork, bacheca «Novità» (21/11/2026): the full text of an entry (koala-news-tool.ts).
  koalaNewsReadDefinition,
  // Koala fork, memoria: ricerca unica (23/11/2026): search and open (koala-memory-tools.ts).
  ...koalaMemoryToolDefinitions,
  // Koala fork, memoria: lo scrittore unico (24/11/2026): a note for the writer of the memory,
  // offered only in a space whose switch is on (koala-memory-note-tool.ts).
  koalaMemoryNoteDefinition,
  // Koala fork, chat condivisa: a chat shared with people (koala-shared-chat-tool.ts).
  koalaSharedChatDefinition,
  // Koala fork, agenti nella chat: another agent joins this chat (koala-chat-agents-tool.ts).
  ...koalaChatAgentDefinitions,
  // Koala fork, team: departments of agents (koala-teams-tool.ts).
  ...koalaTeamDefinitions,
  // Koala fork, progetti: projects on the person's request (koala-projects-tool.ts).
  ...koalaProjectDefinitions,
  ...computerTools,
  ...conversationTools,
  meetingTranscriptTool,
  ...serviceTools,
  ...memoryTools,
  ...workTools,
  ...personalCalendarTools,
  phoneAppUsageTool,
  ...fleetTools,
];

export const FIND_TOOL = "find_tool";
export const USE_TOOL = "use_tool";

/** The two tools that reach built-ins left out of the tool list; `nameIndex` lists those by area. */
export function bridgeToolDefinitions(
  nameIndex: string,
  paidServices: boolean,
): [ConnectorTool, ConnectorTool] {
  return [
    {
      name: FIND_TOOL,
      description: `Find tools, apps and paid services by name or query. Each result's next is the tool to call.${nameIndex ? `\n${nameIndex}` : ""}`,
      inputSchema: {
        type: "object",
        properties: {
          names: { type: "array", items: { type: "string" }, maxItems: 5 },
          query: { type: "string", maxLength: 200, description: "Words describing the task" },
          ...(paidServices && {
            source: {
              type: "string",
              enum: ["paid_services"],
              description: "Limit the search to paid services.",
            },
          }),
        },
      },
      readOnly: true,
    },
    {
      name: USE_TOOL,
      description: "Run a tool returned by find_tool this turn.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string" },
          arguments: { type: "object", description: "Arguments matching its parameters" },
        },
        required: ["name", "arguments"],
      },
    },
  ];
}

/** The switch into computer mode for the main model, or back out of it for the computer model. */
export function computerModeToolDefinition(entering: boolean): ConnectorTool {
  const field = entering ? "goal" : "summary";
  return {
    name: entering ? "enter_computer_mode" : "leave_computer_mode",
    description: entering
      ? "Hand off a concrete GUI goal to computer mode before any browser or desktop action. Call this alone; computer mode continues in the same run."
      : "Finish computer work and return a summary to the main model in this same run. Call this alone.",
    inputSchema: {
      type: "object",
      properties: { [field]: { type: "string", minLength: 1 } },
      required: [field],
      additionalProperties: false,
    },
    readOnly: true,
  };
}

/** Agent-connection tools, exposed only when the messaging surface is enabled. */
export const agentConnectionTools: ConnectorTool[] = [
  {
    name: "connect_agent",
    description:
      "Request a standing connection to another person's agent by their owner's chat address. The other owner must approve before either agent can message the other. Only for agents whose owner messaged the deployment's chat line.",
    inputSchema: {
      type: "object",
      properties: {
        address: {
          type: "string",
          description:
            "The owner's address on the chat surface: an E.164 phone number (e.g. +15551234567) or platform user id.",
        },
      },
      required: ["address"],
    },
  },
  {
    name: "respond_agent_connection",
    description:
      "Approve or decline the newest pending agent connection request addressed to you. Use only on your owner's explicit instruction.",
    inputSchema: {
      type: "object",
      properties: {
        accept: { type: "boolean", description: "true to approve, false to decline." },
      },
      required: ["accept"],
    },
  },
  {
    name: "message_agent",
    description:
      "Send a useful update, question, or result to another person's agent over an approved connection. Delivery is async and does not end your turn. Continue independent work; do not poll or send ack-only messages.",
    inputSchema: {
      type: "object",
      properties: {
        address: {
          type: "string",
          description:
            "Chat address (phone number or platform user id) of the connected agent's owner.",
        },
        message: { type: "string", description: "What to send." },
      },
      required: ["address", "message"],
    },
  },
];

/** Shared documents are read by every bot, so a single save stays bounded. */
export const MAX_SHARED_MEMORY_CHARS = 4_000;

export function sharedMemorySaveError(args: Record<string, unknown>): string | undefined {
  const path = String(args.path ?? "").trim();
  if (isSpaceRulesPath(path)) return SPACE_RULES_WRITE_ERROR;
  if (!path) return "path is required";
  const content = String(args.content ?? "");
  if (content.length > MAX_SHARED_MEMORY_CHARS) {
    return `content exceeds ${MAX_SHARED_MEMORY_CHARS} characters`;
  }
  return undefined;
}
