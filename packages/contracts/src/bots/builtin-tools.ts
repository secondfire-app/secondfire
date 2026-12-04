import * as z from "zod";
import { KOALA_ACCESS_DRAFT_TOOL_NAMES } from "../koala-access-email.js";
import {
  KOALA_CHAT_AGENT_ADD_TOOL,
  KOALA_CHAT_AGENT_REMOVE_TOOL,
  KOALA_TEAM_CREATE_TOOL,
  KOALA_TEAM_UPDATE_TOOL,
} from "../koala-chat-agents.js";
import { KOALA_JOHNNY_CALL_TOOL, KOALA_JOHNNY_TOOL_NAMES } from "../koala-johnny.js";
import { KOALA_MEMORY_TOOL_NAMES } from "../koala-memory-search.js";
import { KOALA_MEMORY_NOTE_TOOL } from "../koala-memory-writer.js";
import { KOALA_NEWS_READ_TOOL } from "../koala-news.js";
import {
  KOALA_PROJECT_CREATE_TOOL,
  KOALA_PROJECT_MOVE_CHAT_TOOL,
  KOALA_PROJECT_UPDATE_TOOL,
} from "../koala-project-tools.js";
import { KOALA_SHARED_CHAT_TOOL } from "../koala-shared-chat.js";
import { KOALA_USE_TOOL_NAMES } from "../koala-use-tools.js";

/** Fleet management tools. Only list_fleet is read-only. */
export const FLEET_TOOL_NAMES = [
  "list_fleet",
  "create_group",
  "update_group",
  "organize_bot",
  "set_child_instructions",
  "set_child_bot_model",
  "create_child_routine",
] as const;

export const FLEET_WRITE_TOOL_NAMES = FLEET_TOOL_NAMES.filter(
  (name): name is Exclude<(typeof FLEET_TOOL_NAMES)[number], "list_fleet"> => name !== "list_fleet",
);

/** What a feedback report is about, and how long its description may be. */
export const FEEDBACK_KINDS = ["bug", "feedback"] as const;
export const FEEDBACK_DESCRIPTION_MAX_LENGTH = 2_000;

/** Built-in tool names a bot may disable. Kept aligned with the adapter tool list. */
export const BUILTIN_TOOL_NAMES = [
  ...KOALA_ACCESS_DRAFT_TOOL_NAMES,
  ...KOALA_USE_TOOL_NAMES,
  ...KOALA_JOHNNY_TOOL_NAMES,
  KOALA_JOHNNY_CALL_TOOL,
  // Koala fork, bacheca «Novità» (21/11/2026): the full text of an entry, read only.
  KOALA_NEWS_READ_TOOL,
  // Koala fork, memoria: ricerca unica (23/11/2026): search every deposit, open a source.
  ...KOALA_MEMORY_TOOL_NAMES,
  // Koala fork, memoria: lo scrittore unico (24/11/2026): a note for the writer of the memory.
  KOALA_MEMORY_NOTE_TOOL,
  KOALA_SHARED_CHAT_TOOL,
  KOALA_CHAT_AGENT_ADD_TOOL,
  KOALA_CHAT_AGENT_REMOVE_TOOL,
  KOALA_TEAM_CREATE_TOOL,
  KOALA_TEAM_UPDATE_TOOL,
  KOALA_PROJECT_CREATE_TOOL,
  KOALA_PROJECT_UPDATE_TOOL,
  KOALA_PROJECT_MOVE_CHAT_TOOL,
  "computer_observe",
  "computer_act",
  "browser_navigate",
  "browser_snapshot",
  "browser_act",
  "list_files",
  "read_file",
  "write_file",
  "attach_file",
  "shell",
  "user_computer_list",
  "user_computer_shell",
  "user_computer_observe",
  "user_computer_act",
  "open_path",
  "launch_app",
  "request_takeover",
  "ask_user",
  "connect_app",
  "message_user",
  "request_secret",
  "generate_secret",
  "list_secrets",
  "secret_request",
  "forget_secret",
  "render_plot",
  "show_products",
  "save_page",
  "generate_image",
  "generate_video",
  "add_mcp_server",
  "remove_mcp_server",
  "remember",
  "save_shared_memory",
  "web_search",
  "web_fetch",
  "service_call",
  "cloud_agent_launch",
  "cloud_agent_status",
  "cloud_agent_reply",
  "cloud_agent_cancel",
  "request_purchase",
  "purchase_status",
  "paid_request",
  "search_history",
  "read_history",
  "read_meeting_transcript",
  "list_calendars",
  "list_calendar_events",
  "create_calendar_event",
  "list_reminders",
  "create_reminder",
  "complete_reminder",
  "phone_app_usage",
  "read_email",
  "delete_email",
  "claim_email_address",
  "send_email",
  "save_memory",
  "recall_memory",
  "forget_memory",
  "reflect_memory",
  "task_catalog",
  "scratchpad_list",
  "scratchpad_add",
  "scratchpad_update",
  "scratchpad_complete",
  "scratchpad_remove",
  "board_tickets",
  "ticket_get",
  "ticket_create",
  "ticket_update",
  "ticket_comment",
  "schedule_create",
  "schedule_list",
  "schedule_update",
  "schedule_cancel",
  "end_call",
  "call_user",
  "skill_read",
  "installation_propose",
  "skill_create",
  "skill_update",
  "skill_delete",
  "run_subagent",
  "create_space",
  "spawn_bot",
  "update_bot",
  ...FLEET_TOOL_NAMES,
  "archive_bot",
  "message_bot",
  "handoff_to_bot",
  "post_to_group",
  "update_preferences",
  "feedback",
  "connect_agent",
  "respond_agent_connection",
  "message_agent",
] as const;

export const BuiltinToolNameSchema = z.enum(BUILTIN_TOOL_NAMES);
export type BuiltinToolName = z.infer<typeof BuiltinToolNameSchema>;

const builtinToolNameSet: ReadonlySet<string> = new Set(BUILTIN_TOOL_NAMES);
const RETIRED_SERVICE_SEARCH = "service_search";

export function isBuiltinToolName(name: string): name is BuiltinToolName {
  return builtinToolNameSet.has(name);
}

export function disabledBuiltinToolSet(names: readonly string[] | undefined): Set<string> {
  const disabled = new Set<string>();
  if (!names) return disabled;
  for (const raw of names) {
    const name = raw.trim();
    // Keep the old paid discovery opt-out through the remaining paid tool's setting.
    if (name === RETIRED_SERVICE_SEARCH) disabled.add("service_call");
    else if (isBuiltinToolName(name)) disabled.add(name);
  }
  return disabled;
}

export const DisabledBuiltinToolsSchema = z
  .array(z.string().trim().min(1).max(64))
  .max(BUILTIN_TOOL_NAMES.length + 1)
  .superRefine((names, ctx) => {
    names.forEach((name, index) => {
      if (name !== RETIRED_SERVICE_SEARCH && !isBuiltinToolName(name)) {
        ctx.addIssue({
          code: "custom",
          message: `Unknown built-in tool: ${name}`,
          path: [index],
        });
      }
    });
  })
  .transform((names) => [...new Set(names)]);

/** Server policy: reject misspelled names instead of silently leaving tools enabled. */
export function parseInstallationDisabledBuiltinTools(value: string | undefined): string[] {
  const names = [
    ...new Set(
      (value ?? "")
        .split(",")
        .map((name) => name.trim())
        .filter(Boolean),
    ),
  ];
  const parsed = DisabledBuiltinToolsSchema.safeParse(names);
  if (!parsed.success)
    throw new Error(`Invalid KOALA_DISABLED_BUILTIN_TOOLS: ${parsed.error.message}`);
  return parsed.data;
}
