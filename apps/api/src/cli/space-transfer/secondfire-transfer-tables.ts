import type { TABLE_PLANS } from "./transfer-tables.js";

type SkippedTable = Extract<(typeof TABLE_PLANS)[string], { skip: string }>;

/**
 * Secondfire's own tables, which a transfer does not copy yet. Rows people would miss, and rows
 * that restrict who may do what, stop the export by name: moving a Space without them would lose
 * work or open what was closed. The rest is short-lived state or something people make again, so
 * the export counts it under "Not copied" and goes on.
 */
const SPACE = "space_id = ANY($1)";
const ORGANIZATION = "organization_id = ANY($3)";
/** Counted for the report, and deleted from the source with the Spaces. */
const leftWith = (where: string) => ({ count: where, leaves: where });
const PILOT_CHATS = `SELECT c.id FROM secondfire_pilot_chats c WHERE c.${SPACE}`;
const PILOT_PROJECTS = `SELECT p.id FROM secondfire_pilot_projects p WHERE p.${SPACE}`;
const PILOT_SOURCES = `SELECT s.id FROM secondfire_pilot_sources s
  WHERE s.project_id IN (${PILOT_PROJECTS}) OR s.chat_id IN (${PILOT_CHATS})`;

/** What stops an export, under the name its message gives it. */
export const REQUIRED_CONTENT: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "shared rooms, projects and teams": {
    secondfire_pilot_projects: SPACE,
    secondfire_pilot_project_people: `project_id IN (${PILOT_PROJECTS})`,
    secondfire_pilot_teams: SPACE,
    secondfire_pilot_team_agents: `team_id IN (SELECT t.id FROM secondfire_pilot_teams t WHERE t.${SPACE})`,
    secondfire_pilot_chats: SPACE,
    secondfire_pilot_chat_people: `chat_id IN (${PILOT_CHATS})`,
    secondfire_pilot_chat_invites: `chat_id IN (${PILOT_CHATS})`,
    secondfire_pilot_chat_agents: `chat_id IN (${PILOT_CHATS})`,
    secondfire_pilot_chat_messages: `chat_id IN (${PILOT_CHATS})`,
    secondfire_pilot_chat_answer_requests: `chat_id IN (${PILOT_CHATS})`,
    secondfire_pilot_practice_models: `chat_id IN (${PILOT_CHATS})`,
    secondfire_pilot_sources: `project_id IN (${PILOT_PROJECTS}) OR chat_id IN (${PILOT_CHATS})`,
    secondfire_pilot_source_versions: `source_id IN (${PILOT_SOURCES})`,
  },
  "shared memory": {
    secondfire_pilot_memory_settings: SPACE,
    secondfire_pilot_memory_entries: SPACE,
    secondfire_pilot_memory_revisions: `entry_id IN (SELECT e.id FROM secondfire_pilot_memory_entries e WHERE e.${SPACE})`,
    secondfire_pilot_memory_receipts: SPACE,
  },
  "help requests": {
    secondfire_johnny_cases: SPACE,
    secondfire_johnny_followed: SPACE,
    secondfire_johnny_acknowledgements: `room_id IN (${PILOT_CHATS})`,
    secondfire_johnny_settings: SPACE,
  },
  "who may use which model, bot or key": {
    secondfire_pilot_models: SPACE,
    secondfire_pilot_people: SPACE,
    secondfire_pilot_agents: SPACE,
    secondfire_pilot_agent_roles: SPACE,
    secondfire_pilot_space_rules: SPACE,
    secondfire_model_level_blocks: SPACE,
    secondfire_personal_models_disabled: ORGANIZATION,
    secondfire_key_settings: SPACE,
  },
  "document levels and delivery choices": {
    secondfire_document_levels: `artifact_id IN (SELECT a.id FROM artifacts a WHERE a."spaceId" = ANY($1))`,
    secondfire_document_deliveries: SPACE,
    secondfire_delivery_rules: SPACE,
  },
  "computer access choices": {
    secondfire_bot_computer_defaults: `${SPACE} OR ${ORGANIZATION}`,
    secondfire_pilot_bots: SPACE,
    secondfire_freefall_allow_rules: SPACE,
    secondfire_freefall_rule_origins: SPACE,
  },
  "callback restrictions and upcoming appointments": {
    phone_callback_claims:
      'ends > now() AND call_id IN (SELECT id FROM phone_calls WHERE "spaceId" = ANY($1))',
    phone_callback_checks: '"spaceId" = ANY($1)',
  },
  "messages waiting to be sent": {
    secondfire_chat_send_queue: SPACE,
    pilot_home_sends: `${SPACE} AND state = 'held'`,
  },
  // Encrypted copies that exist nowhere else, kept even after the organization memory is off.
  "archived copies of the organization memory": {
    secondfire_organization_memory_archives: ORGANIZATION,
  },
  // A receipt without a Space is about one deleted earlier; it belongs to the organization.
  "receipts of erased personal data": {
    secondfire_pilot_erasure_receipts: `${SPACE} OR (space_id IS NULL AND ${ORGANIZATION})`,
  },
};

const AGAIN = "people set it again on the destination";
const ENDED = "state of work that ended on the source";
const HISTORY = "history stays with the install that recorded it";
const MEMORY_OFF = "left over from an organization memory that is now off";

export const SECONDFIRE_TABLE_PLANS: Readonly<Record<string, SkippedTable>> = {
  ...Object.fromEntries(
    Object.entries(REQUIRED_CONTENT).flatMap(([label, tables]) =>
      Object.keys(tables).map((table) => [table, { skip: `${label} stop the export` }]),
    ),
  ),
  // Only a live reservation stops the move. Settled receipts never carry sessions to another host.
  pilot_home_sends: { skip: ENDED, ...leftWith(`${SPACE} AND state <> 'held'`) },
  secondfire_appearance: { skip: AGAIN, count: "user_id = ANY($2)" },
  secondfire_program_keys: {
    skip: "these keys work only on this install, and delete-source removes them: make new ones on the destination and give them to each program",
    ...leftWith(SPACE),
  },
  secondfire_johnny_connections: { skip: AGAIN, ...leftWith(SPACE) },
  secondfire_chat_send_queue_marks: { skip: ENDED, leaves: SPACE },
  secondfire_freefall_temporary: { skip: ENDED, leaves: SPACE },
  secondfire_pilot_confirmations: { skip: ENDED, leaves: SPACE },
  secondfire_pilot_runs: { skip: ENDED, leaves: SPACE },
  secondfire_pilot_stops: { skip: ENDED, leaves: SPACE },
  secondfire_pilot_stop_runs: { skip: ENDED, leaves: SPACE },
  secondfire_pilot_burned_starts: { skip: ENDED, leaves: SPACE },
  pilot_voice_cues: {
    skip: "fixed speech belongs to the personal voice connection",
    count: '"userId" = ANY($2)',
  },
  pilot_web_push_devices: {
    skip: "a browser registers again at the destination",
    count: '"userId" = ANY($2)',
  },
  pilot_web_push_deliveries: { skip: ENDED, leaves: SPACE },
  // The number stays with the phone account of this installation, which settles it by itself.
  phone_line_purchases: { skip: ENDED },
  // A yes of ten minutes, for a computer that does not move with the Space.
  // It is about the keys of this installation, not about a Space.
  pilot_key_change: { skip: ENDED },
  pilot_work: { skip: ENDED, leaves: SPACE },
  pilot_history: { skip: HISTORY, leaves: SPACE },
  pilot_logins: { skip: AGAIN, ...leftWith(SPACE) },
  pilot_sign_ins: { skip: AGAIN, ...leftWith(SPACE) },
  pilot_person_sign_ins: { skip: AGAIN, ...leftWith(SPACE) },
  secondfire_johnny_review_receipts: { skip: HISTORY, leaves: SPACE },
  // Memory in use stops the export in `requireLocalSpaceMemory`. A connection turned on again after
  // it is not named here, so the organization it belongs to cannot be deleted.
  secondfire_organization_memory_connections: {
    skip: MEMORY_OFF,
    leaves: `${ORGANIZATION} AND status = 'off'`,
  },
  secondfire_organization_memory_links: { skip: MEMORY_OFF, leaves: ORGANIZATION },
  secondfire_organization_memory_migrations: { skip: MEMORY_OFF, leaves: ORGANIZATION },
  secondfire_arkbrain_space_seeds: { skip: MEMORY_OFF, leaves: `${SPACE} OR ${ORGANIZATION}` },
  secondfire_arkbrain_bot_seeds: {
    skip: MEMORY_OFF,
    leaves: `${ORGANIZATION} OR bot_id IN (SELECT b.id FROM bots b WHERE b."spaceId" = ANY($1))`,
  },
  // Still owed to the outside memory, so any row stops delete-source instead of leaving with it.
  secondfire_arkbrain_event_purges: { skip: MEMORY_OFF },
  // A marked thread stops the export in `requireLocalSpaceMemory`.
  secondfire_restricted_memory_threads: { skip: MEMORY_OFF },
};
