import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Client, escapeIdentifier } from "pg";
import { provisionRuntimeRole } from "./database/database-access.js";
import { deployMigrations } from "./database/deferred-migrations.js";

const PREFIX = "koala_access_isolated_";

/** Applied after the historical Koala installations used by the upgrade tests. */
export const OFFICIAL_GIRO_13_MIGRATIONS = [
  "20261231230000_ticket_archive",
  "20270104120000_page_version_abilities",
  "20270104130000_page_apps",
  "20270104140000_paired_device_kind",
  "20270105120000_usage_records_covering_idx",
  "20270105120001_drop_usage_records_space_user_created_idx",
  "20270105140000_lease_change_signals",
  "20270105150000_mcp_oauth",
  "20270105160000_computer_own_connection",
  "20270105160000_member_mcp_assignments",
  "20270105160001_retire_bot_wide_mcp_key",
  "20270105160002_mcp_card_history",
  "20270106090000_ai_data_declines",
  "20270107000000_computer_size_settings",
  "20270107000100_computers_user_idx",
  "20270107000200_link_plugin_submissions_to_claims",
  "20270108000000_space_pause",
  "20270109000000_model_credit_audit_checkpoint",
  "20270109000001_agent_skills_user_idx_concurrent",
  "20270109000002_runs_bot_lease_fence_idx_concurrent",
  "20270109000003_first_account_setup",
  "20270110000000_model_credit_grant",
  "20270110000000_model_oauth_session_left",
  "20270111000000_device_invocations",
  "20270111000000_routine_failure_paused",
  "20270111100000_message_reply_quotes",
  "20270112000000_message_pins",
  "20270112000001_message_pins_idx_concurrent",
  "20270112120000_message_history_search_with_products",
  "20270112120100_drop_message_history_search_steps_idx",
  "20270113120000_bot_model_credential",
] as const;

/** Destructive follow-ups held until the second deploy on an existing installation. */
export const DEFERRED_GIRO_13_MIGRATIONS = [
  "20270105120001_drop_usage_records_space_user_created_idx",
  "20270105160001_retire_bot_wide_mcp_key",
  "20270112120100_drop_message_history_search_steps_idx",
] as const;

function withDatabase(url: string, name: string) {
  const parsed = new URL(url);
  parsed.pathname = `/${name}`;
  return parsed.toString();
}

/**
 * A migrated database of its own for a fork suite that creates tables, policies or dense rows.
 * The shared verification database never sees those objects, their rows or their planner
 * statistics; dropping the database removes everything, including after a failed test.
 */
export async function createIsolatedKoalaDatabase(migrationsDir?: string) {
  const sharedMigrationUrl = process.env.DATABASE_MIGRATION_URL;
  const sharedRuntimeUrl = process.env.DATABASE_URL;
  if (!sharedMigrationUrl || !sharedRuntimeUrl)
    throw new Error("Isolated Koala database needs DATABASE_MIGRATION_URL and DATABASE_URL");
  const name = `${PREFIX}${randomUUID().replaceAll("-", "")}`;
  const migrationUrl = withDatabase(sharedMigrationUrl, name);
  const runtimeUrl = withDatabase(sharedRuntimeUrl, name);
  const admin = async (statement: string) => {
    const client = new Client({ connectionString: sharedMigrationUrl });
    await client.connect();
    try {
      await client.query(statement);
    } finally {
      await client.end();
    }
  };
  const drop = () => admin(`DROP DATABASE IF EXISTS ${escapeIdentifier(name)} WITH (FORCE)`);
  await admin(`CREATE DATABASE ${escapeIdentifier(name)}`);
  try {
    await deployMigrations({
      migrationUrl,
      migrationsDir,
      dbPackageDir: fileURLToPath(new URL("..", import.meta.url)),
    });
    const { warning } = await provisionRuntimeRole(migrationUrl, runtimeUrl);
    if (warning) throw new Error(`Isolated Koala database runtime login: ${warning}`);
  } catch (error) {
    await drop();
    throw error;
  }
  return { name, migrationUrl, runtimeUrl, drop };
}
