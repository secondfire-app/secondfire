import { i18n } from "@lingui/core";
import { t } from "@lingui/core/macro";
import type { BuiltinToolName } from "@rakazo/contracts";

/**
 * Koala: what each built-in tool does, in the reader's language. The original shows the tool's
 * technical name with the underscores removed, which stayed English on an Italian screen. The
 * English text is that same name, so an English screen does not change. The context tells these
 * names apart from the same English words used elsewhere in the catalogs; the extractor reads it
 * only as a literal, hence the repetition. Typed by tool name: a tool added to the list without a
 * label here fails the type check.
 */
const TOOL_LABELS: Record<BuiltinToolName, () => string> = {
  installation_propose: () => t({ context: "Koala tool name", message: "Propose installation" }),
  koala_make_common: () => t({ context: "Koala tool name", message: "Make common" }),
  koala_prepare_email: () => t({ context: "Koala tool name", message: "Koala prepare email" }),
  johnny_turn_errors: () => t({ context: "Koala tool name", message: "Johnny turn errors" }),
  johnny_gateway_decisions: () =>
    t({ context: "Koala tool name", message: "Johnny gateway decisions" }),
  johnny_computers: () => t({ context: "Koala tool name", message: "Johnny computers" }),
  johnny_service_health: () => t({ context: "Koala tool name", message: "Johnny service health" }),
  johnny_turn_log: () => t({ context: "Koala tool name", message: "Johnny turn log" }),
  johnny_pass_to_direction: () =>
    t({ context: "Koala tool name", message: "Johnny pass to direction" }),
  call_johnny: () => t({ context: "Koala tool name", message: "Call Johnny" }),
  read_news: () => t({ context: "Koala tool name", message: "Read news" }),
  cerca_memoria: () => t({ context: "Koala tool name", message: "Search memory" }),
  apri_fonte: () => t({ context: "Koala tool name", message: "Open source" }),
  nota_per_la_memoria: () => t({ context: "Koala tool name", message: "Note for memory" }),
  create_shared_chat: () => t({ context: "Koala tool name", message: "Create shared chat" }),
  add_chat_agent: () => t({ context: "Koala tool name", message: "Add chat agent" }),
  remove_chat_agent: () => t({ context: "Koala tool name", message: "Remove chat agent" }),
  create_team: () => t({ context: "Koala tool name", message: "Create team" }),
  update_team: () => t({ context: "Koala tool name", message: "Update team" }),
  create_project: () => t({ context: "Koala tool name", message: "Create project" }),
  update_project: () => t({ context: "Koala tool name", message: "Update project" }),
  move_chat_to_project: () => t({ context: "Koala tool name", message: "Move chat to project" }),
  computer_observe: () => t({ context: "Koala tool name", message: "Computer observe" }),
  computer_act: () => t({ context: "Koala tool name", message: "Computer act" }),
  browser_navigate: () => t({ context: "Koala tool name", message: "Browser navigate" }),
  browser_snapshot: () => t({ context: "Koala tool name", message: "Browser snapshot" }),
  browser_act: () => t({ context: "Koala tool name", message: "Browser act" }),
  list_files: () => t({ context: "Koala tool name", message: "List files" }),
  read_file: () => t({ context: "Koala tool name", message: "Read file" }),
  write_file: () => t({ context: "Koala tool name", message: "Write file" }),
  attach_file: () => t({ context: "Koala tool name", message: "Attach file" }),
  shell: () => t({ context: "Koala tool name", message: "Shell" }),
  user_computer_shell: () => t({ context: "Koala tool name", message: "User computer shell" }),
  user_computer_list: () => t({ context: "Koala tool name", message: "User computer list" }),
  user_computer_observe: () => t({ context: "Koala tool name", message: "User computer observe" }),
  user_computer_act: () => t({ context: "Koala tool name", message: "User computer act" }),
  open_path: () => t({ context: "Koala tool name", message: "Open path" }),
  launch_app: () => t({ context: "Koala tool name", message: "Launch app" }),
  request_takeover: () => t({ context: "Koala tool name", message: "Request takeover" }),
  ask_user: () => t({ context: "Koala tool name", message: "Ask user" }),
  connect_app: () => t({ context: "Koala tool name", message: "Connect app" }),
  message_user: () => t({ context: "Koala tool name", message: "Message user" }),
  request_secret: () => t({ context: "Koala tool name", message: "Request secret" }),
  generate_secret: () => t({ context: "Koala tool name", message: "Generate secret" }),
  list_secrets: () => t({ context: "Koala tool name", message: "List secrets" }),
  secret_request: () => t({ context: "Koala tool name", message: "Secret request" }),
  forget_secret: () => t({ context: "Koala tool name", message: "Forget secret" }),
  render_plot: () => t({ context: "Koala tool name", message: "Render plot" }),
  save_page: () => t({ context: "Koala tool name", message: "Save page" }),
  generate_image: () => t({ context: "Koala tool name", message: "Generate image" }),
  generate_video: () => t({ context: "Koala tool name", message: "Generate video" }),
  remove_mcp_server: () => t({ context: "Koala tool name", message: "Remove MCP server" }),
  list_calendars: () => t({ context: "Koala tool name", message: "List calendars" }),
  list_calendar_events: () => t({ context: "Koala tool name", message: "List calendar events" }),
  create_calendar_event: () => t({ context: "Koala tool name", message: "Create calendar event" }),
  list_reminders: () => t({ context: "Koala tool name", message: "List reminders" }),
  create_reminder: () => t({ context: "Koala tool name", message: "Create reminder" }),
  complete_reminder: () => t({ context: "Koala tool name", message: "Complete reminder" }),
  add_mcp_server: () => t({ context: "Koala tool name", message: "Add mcp server" }),
  remember: () => t({ context: "Koala tool name", message: "Remember" }),
  save_shared_memory: () => t({ context: "Koala tool name", message: "Save shared memory" }),
  web_search: () => t({ context: "Koala tool name", message: "Web search" }),
  web_fetch: () => t({ context: "Koala tool name", message: "Web fetch" }),
  service_call: () => t({ context: "Koala tool name", message: "Service call" }),
  cloud_agent_launch: () => t({ context: "Koala tool name", message: "Cloud agent launch" }),
  cloud_agent_status: () => t({ context: "Koala tool name", message: "Cloud agent status" }),
  cloud_agent_reply: () => t({ context: "Koala tool name", message: "Cloud agent reply" }),
  cloud_agent_cancel: () => t({ context: "Koala tool name", message: "Cloud agent cancel" }),
  request_purchase: () => t({ context: "Koala tool name", message: "Request purchase" }),
  purchase_status: () => t({ context: "Koala tool name", message: "Purchase status" }),
  paid_request: () => t({ context: "Koala tool name", message: "Paid request" }),
  search_history: () => t({ context: "Koala tool name", message: "Search history" }),
  read_history: () => t({ context: "Koala tool name", message: "Read history" }),
  read_meeting_transcript: () =>
    t({ context: "Koala tool name", message: "Read meeting transcript" }),
  read_email: () => t({ context: "Koala tool name", message: "Read email" }),
  delete_email: () => t({ context: "Koala tool name", message: "Delete email" }),
  claim_email_address: () => t({ context: "Koala tool name", message: "Claim email address" }),
  send_email: () => t({ context: "Koala tool name", message: "Send email" }),
  save_memory: () => t({ context: "Koala tool name", message: "Save memory" }),
  recall_memory: () => t({ context: "Koala tool name", message: "Recall memory" }),
  forget_memory: () => t({ context: "Koala tool name", message: "Forget memory" }),
  reflect_memory: () => t({ context: "Koala tool name", message: "Reflect memory" }),
  task_catalog: () => t({ context: "Koala tool name", message: "Task catalog" }),
  scratchpad_list: () => t({ context: "Koala tool name", message: "Scratchpad list" }),
  scratchpad_add: () => t({ context: "Koala tool name", message: "Scratchpad add" }),
  scratchpad_update: () => t({ context: "Koala tool name", message: "Scratchpad update" }),
  scratchpad_complete: () => t({ context: "Koala tool name", message: "Scratchpad complete" }),
  scratchpad_remove: () => t({ context: "Koala tool name", message: "Scratchpad remove" }),
  board_tickets: () => t({ context: "Koala tool name", message: "Board tickets" }),
  ticket_get: () => t({ context: "Koala tool name", message: "Ticket get" }),
  ticket_create: () => t({ context: "Koala tool name", message: "Ticket create" }),
  ticket_update: () => t({ context: "Koala tool name", message: "Ticket update" }),
  ticket_comment: () => t({ context: "Koala tool name", message: "Ticket comment" }),
  schedule_create: () => t({ context: "Koala tool name", message: "Schedule create" }),
  schedule_list: () => t({ context: "Koala tool name", message: "Schedule list" }),
  schedule_update: () => t({ context: "Koala tool name", message: "Schedule update" }),
  schedule_cancel: () => t({ context: "Koala tool name", message: "Schedule cancel" }),
  end_call: () => t({ context: "Koala tool name", message: "End call" }),
  call_user: () => t({ context: "Koala tool name", message: "Call user" }),
  skill_read: () => t({ context: "Koala tool name", message: "Skill read" }),
  skill_create: () => t({ context: "Koala tool name", message: "Skill create" }),
  skill_update: () => t({ context: "Koala tool name", message: "Skill update" }),
  skill_delete: () => t({ context: "Koala tool name", message: "Skill delete" }),
  run_subagent: () => t({ context: "Koala tool name", message: "Run subagent" }),
  create_space: () => t({ context: "Koala tool name", message: "Create space" }),
  spawn_bot: () => t({ context: "Koala tool name", message: "Spawn bot" }),
  update_bot: () => t({ context: "Koala tool name", message: "Update bot" }),
  list_fleet: () => t({ context: "Koala tool name", message: "List fleet" }),
  create_group: () => t({ context: "Koala tool name", message: "Create group" }),
  update_group: () => t({ context: "Koala tool name", message: "Update group" }),
  organize_bot: () => t({ context: "Koala tool name", message: "Organize bot" }),
  set_child_instructions: () =>
    t({ context: "Koala tool name", message: "Set child instructions" }),
  set_child_bot_model: () => t({ context: "Koala tool name", message: "Set child bot model" }),
  create_child_routine: () => t({ context: "Koala tool name", message: "Create child routine" }),
  archive_bot: () => t({ context: "Koala tool name", message: "Archive bot" }),
  message_bot: () => t({ context: "Koala tool name", message: "Message bot" }),
  post_to_group: () => t({ context: "Koala tool name", message: "Post to group" }),
  handoff_to_bot: () => t({ context: "Koala tool name", message: "Handoff to bot" }),
  update_preferences: () => t({ context: "Koala tool name", message: "Update preferences" }),
  feedback: () => t({ context: "Koala tool name", message: "Feedback" }),
  phone_app_usage: () => t({ context: "Koala tool name", message: "Phone app usage" }),
  show_products: () => t({ context: "Koala tool name", message: "Show products" }),
  connect_agent: () => t({ context: "Koala tool name", message: "Connect agent" }),
  respond_agent_connection: () =>
    t({ context: "Koala tool name", message: "Respond agent connection" }),
  message_agent: () => t({ context: "Koala tool name", message: "Message agent" }),
};

/** The original's wording, kept for a name this list does not know (a tool from a newer server). */
function plainToolName(name: string) {
  const words = name.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function koalaToolLabel(name: string): string {
  const label = Object.hasOwn(TOOL_LABELS, name) ? TOOL_LABELS[name as BuiltinToolName] : undefined;
  return label ? label() : plainToolName(name);
}

/**
 * Koala fork, revisione coordinatore (21/11/2026): the tool a confirmation card names. An English
 * screen keeps the tool's own name, as the original card showed it; other languages read a label.
 */
export function koalaCardToolLabel(name: string): string {
  return i18n.locale?.startsWith("en") ? name : koalaToolLabel(name);
}
