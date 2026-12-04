import type { ConnectorTool } from "@rakazo/adapter-kit";
import type { BuiltinToolName, KoalaEffectiveAccess } from "@rakazo/contracts";
import { connectorToolRequiresApproval } from "@rakazo/core";

export type KoalaToolCategory = "read" | "draft" | "email" | "file" | "computer" | "other";

/** Every built-in must be reviewed here. Approval gates still run after this permission gate. */
export const KOALA_BUILTIN_TOOL_CATEGORIES = {
  computer_observe: "computer",
  computer_act: "computer",
  browser_navigate: "computer",
  browser_snapshot: "computer",
  browser_act: "computer",
  list_files: "read",
  read_file: "read",
  write_file: "file",
  attach_file: "draft",
  shell: "computer",
  user_computer_shell: "computer",
  user_computer_list: "computer",
  user_computer_observe: "computer",
  user_computer_act: "computer",
  open_path: "computer",
  launch_app: "computer",
  request_takeover: "computer",
  ask_user: "draft",
  connect_app: "other",
  message_user: "draft",
  request_secret: "other",
  generate_secret: "other",
  list_secrets: "read",
  secret_request: "computer",
  forget_secret: "other",
  render_plot: "draft",
  save_page: "draft",
  koala_prepare_email: "draft",
  koala_make_common: "other",
  johnny_turn_errors: "read",
  johnny_gateway_decisions: "read",
  johnny_computers: "read",
  johnny_service_health: "read",
  johnny_turn_log: "read",
  johnny_pass_to_direction: "draft",
  // Anyone of the company may call Johnny; the database limits how often.
  call_johnny: "draft",
  // Koala fork, bacheca «Novità»: reads the installation's news board, written by the operator.
  read_news: "read",
  // Koala fork, memoria: ricerca unica: read with the permissions of the person the turn is for.
  cerca_memoria: "read",
  apri_fonte: "read",
  // Koala fork, memoria: lo scrittore unico: a note for the writer, as remember was.
  nota_per_la_memoria: "other",
  // Koala fork, chat condivisa: shares a chat with people; the tool checks who may be invited.
  create_shared_chat: "other",
  // Koala fork, agenti nella chat: the chat service checks who may join.
  add_chat_agent: "other",
  remove_chat_agent: "other",
  // Koala fork, team: the teams service checks who may create or change a team.
  create_team: "other",
  update_team: "other",
  // Koala fork, progetti: the projects' barrier checks who may create or change a project.
  create_project: "other",
  update_project: "other",
  move_chat_to_project: "other",
  generate_image: "other",
  generate_video: "other",
  add_mcp_server: "other",
  remove_mcp_server: "other",
  list_calendars: "read",
  list_calendar_events: "read",
  create_calendar_event: "other",
  list_reminders: "read",
  create_reminder: "other",
  complete_reminder: "other",
  remember: "other",
  save_shared_memory: "other",
  web_search: "read",
  web_fetch: "read",
  service_call: "other",
  cloud_agent_launch: "computer",
  cloud_agent_status: "read",
  cloud_agent_reply: "computer",
  cloud_agent_cancel: "other",
  request_purchase: "other",
  purchase_status: "read",
  paid_request: "other",
  search_history: "read",
  read_history: "read",
  read_meeting_transcript: "read",
  read_email: "read",
  delete_email: "email",
  claim_email_address: "email",
  send_email: "email",
  save_memory: "other",
  recall_memory: "read",
  forget_memory: "other",
  reflect_memory: "read",
  task_catalog: "read",
  scratchpad_list: "read",
  scratchpad_add: "other",
  scratchpad_update: "other",
  scratchpad_complete: "other",
  scratchpad_remove: "other",
  board_tickets: "read",
  ticket_get: "read",
  ticket_create: "other",
  ticket_update: "other",
  ticket_comment: "other",
  schedule_create: "other",
  schedule_list: "read",
  schedule_update: "other",
  schedule_cancel: "other",
  end_call: "draft",
  call_user: "other",
  skill_read: "read",
  installation_propose: "other",
  skill_create: "other",
  skill_update: "other",
  skill_delete: "other",
  run_subagent: "other",
  create_space: "other",
  spawn_bot: "other",
  update_bot: "other",
  archive_bot: "other",
  message_bot: "other",
  post_to_group: "other",
  handoff_to_bot: "other",
  update_preferences: "other",
  feedback: "other",
  phone_app_usage: "other",
  show_products: "file",
  connect_agent: "other",
  respond_agent_connection: "other",
  message_agent: "other",
  list_fleet: "read",
  create_group: "other",
  update_group: "other",
  organize_bot: "other",
  set_child_instructions: "other",
  set_child_bot_model: "other",
  create_child_routine: "other",
} satisfies Record<BuiltinToolName, KoalaToolCategory>;

export const KOALA_LIMITED_SPENDING_TOOLS = new Set([
  "request_purchase",
  "paid_request",
  "service_call",
]);

/** Source and operation identifiers, never provider prose or user-supplied descriptions. */
function toolNames(name: string, tool?: ConnectorTool) {
  return [name, tool?.route?.toolName, tool?.route?.connectorId, tool?.route?.catalogGroup]
    .filter(Boolean)
    .join("_")
    .replace(/([a-z])([A-Z])/g, "$1_$2")
    .replace(/[^a-z0-9]+/gi, "_")
    .toLowerCase();
}
const MAIL =
  /(^|_)(mail|email|emails|mailbox|gmail|outlook|exchange|mailchimp|sendgrid|smtp|imap|postmark|ses)(_|$)/;
const FILE =
  /(^|_)(file|files|folder|folders|document|documents|doc|docs|drive|gdrive|onedrive|dropbox|filesystem|sharepoint|spreadsheet|spreadsheets|sheet|sheets|workbook|excel)(_|$)/;
const COMPUTER =
  /(^|_)(computer|desktop|browser|shell|terminal|command|commands|execute|exec|click|navigate)(_|$)/;
const SPENDING =
  /(^|_)(pay|payment|payments|paid|purchase|buy|charge|checkout|transfer|refund|stripe|paypal|adyen|braintree|paddle)(_|$)/;
const NEW_MAIL_DRAFT = /(^|_)(create|update|save)_(email_|mail_|message_)?drafts?$/;

export function koalaToolCategory(
  name: string,
  tool?: ConnectorTool,
  args?: Record<string, unknown>,
): KoalaToolCategory {
  // New pages default to private and belong to Run.userId. Existing pages may already be shared.
  if (name === "save_page" && String(args?.pageId ?? "").trim()) return "file";
  if (Object.hasOwn(KOALA_BUILTIN_TOOL_CATEGORIES, name))
    return KOALA_BUILTIN_TOOL_CATEGORIES[name as BuiltinToolName];
  const names = toolNames(name, tool);
  const operation = toolNames(tool?.route?.toolName ?? name);
  // Observation adapters can initialize/focus a computer, so they are conservatively computer tools.
  if (COMPUTER.test(names)) return "computer";
  const read = tool?.readOnly === true && !connectorToolRequiresApproval(operation, true);
  if (MAIL.test(names)) {
    if (read) return "read";
    if (NEW_MAIL_DRAFT.test(operation)) return "draft";
    return "email";
  }
  if (read) return "read";
  if (FILE.test(names)) return "file";
  return "other";
}

export function koalaToolAllowed(
  access: KoalaEffectiveAccess,
  name: string,
  tool?: ConnectorTool,
  args?: Record<string, unknown>,
): boolean {
  if (access.level === "hidden") return false;
  if (access.level === "full") return true;
  const category = koalaToolCategory(name, tool, args);
  // Spending is stricter than other actions, including recognizable connected-app payments.
  if (
    KOALA_LIMITED_SPENDING_TOOLS.has(name) ||
    (category !== "read" && SPENDING.test(toolNames(name, tool)))
  )
    return false;
  if (category === "read" || category === "draft") return true;
  const limits = access.boundaries;
  if (limits.mode !== "act") return false;
  if (category === "email") return limits.email;
  if (category === "file") return limits.files;
  if (category === "computer") return limits.computer && limits.email && limits.files;
  return true;
}
