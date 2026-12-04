import { KOALA_MEMORY_NOTE_TOOL } from "@rakazo/contracts";

/**
 * Koala fork, memoria: lo scrittore unico, fase 1 (24/11/2026). Which tools bring into a turn a
 * text from outside the company. What an agent says in a turn in which it used one of them may
 * rest on an email, a web page or a file: the writer of the memory keeps it as a finding to
 * confirm. A tool that only reads the company's own memory and state does not: a fact the agent
 * read again from the memory must not go back to «da confermare».
 *
 * Both lists are explicit. A tool in neither is taken as coming from outside, and a test fails
 * until someone classifies it (koala-memory-writer-tools.test.ts).
 */
export const KOALA_WRITER_INSIDE_TOOLS: ReadonlySet<string> = new Set([
  // The memory and its search.
  "remember",
  "save_memory",
  "save_shared_memory",
  "recall_memory",
  "reflect_memory",
  "forget_memory",
  "cerca_memoria",
  "apri_fonte",
  KOALA_MEMORY_NOTE_TOOL,
  "koala_make_common",
  // The chats of the space, as the company wrote them.
  "search_history",
  "read_history",
  // Notes of work, reminders and routines.
  "scratchpad_add",
  "scratchpad_update",
  "scratchpad_complete",
  "scratchpad_remove",
  "scratchpad_list",
  "schedule_create",
  "schedule_list",
  "schedule_update",
  "schedule_cancel",
  "list_reminders",
  "create_reminder",
  "complete_reminder",
  "task_catalog",
  "board_tickets",
  "ticket_create",
  "ticket_get",
  "ticket_update",
  "ticket_comment",
  // Who is in the space: agents, teams, chats, projects.
  "list_fleet",
  "organize_bot",
  "update_bot",
  "update_preferences",
  "spawn_bot",
  "create_shared_chat",
  "add_chat_agent",
  "remove_chat_agent",
  "create_team",
  "update_team",
  "create_project",
  "update_project",
  "move_chat_to_project",
  "create_space",
  "create_group",
  "update_group",
  "set_child_instructions",
  "set_child_bot_model",
  "create_child_routine",
  "archive_bot",
  "handoff_to_bot",
  // What the agent says or asks to the people of the chat, and Koala's own board and helpers.
  "message_user",
  "ask_user",
  "end_call",
  "call_user",
  "request_takeover",
  "feedback",
  "read_news",
  "call_johnny",
  "skill_read",
  "installation_propose",
  "skill_create",
  "skill_update",
  "skill_delete",
  "render_plot",
  "show_products",
  "save_page",
  "attach_file",
  "request_secret",
  "generate_secret",
  "list_secrets",
  "forget_secret",
  "secret_request",
  "connect_app",
  "add_mcp_server",
  "remove_mcp_server",
  "list_calendars",
  "claim_email_address",
  "request_purchase",
  "purchase_status",
]);

/** Tools whose result is, or may carry, a text nobody of the company wrote. */
export const KOALA_WRITER_OUTSIDE_TOOLS: ReadonlySet<string> = new Set([
  // The web and the browser.
  "web_search",
  "web_fetch",
  "computer_observe",
  "computer_act",
  "browser_navigate",
  "browser_snapshot",
  "browser_act",
  "open_path",
  "launch_app",
  // Mail and messages from other people or other agents.
  "read_email",
  "send_email",
  "koala_prepare_email",
  "message_bot",
  "post_to_group",
  "run_subagent",
  "list_calendar_events",
  "create_calendar_event",
  "read_meeting_transcript",
  // Files, attachments and the shell.
  "read_file",
  "list_files",
  "write_file",
  "shell",
  "user_computer_shell",
  "user_computer_list",
  "user_computer_observe",
  "user_computer_act",
  "phone_app_usage",
  "generate_image",
  "generate_video",
  // Paid services and agents that work elsewhere.
  "service_call",
  "paid_request",
  "cloud_agent_launch",
  "cloud_agent_status",
  "cloud_agent_reply",
  "cloud_agent_cancel",
  "delete_email",
  // Johnny's diagnosis reads logs and computers.
  "johnny_turn_errors",
  "johnny_gateway_decisions",
  "johnny_computers",
  "johnny_service_health",
  "johnny_turn_log",
  "johnny_pass_to_direction",
]);

/**
 * Whether a tool brings text from outside. Unknown tools do: every connection (an app, an MCP
 * server), every tool added later and every tool the history no longer names.
 */
export function koalaWriterToolFromOutside(name: string | null | undefined): boolean {
  return !name || !KOALA_WRITER_INSIDE_TOOLS.has(name);
}
