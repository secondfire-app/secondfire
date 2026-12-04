import { createHash, randomUUID } from "node:crypto";
import type { Client } from "pg";
import { escapeIdentifier } from "pg";

const references = [
  "threadId",
  "sourceThreadId",
  "messageId",
  "sourceMessageId",
  "threadMessageId",
  "runId",
];

/** Real invented rows, including indirect parents: an empty table cannot prove isolation. */
export async function seedKoalaChatReferenceRows(owner: Client, id: (name: string) => string) {
  const seed = randomUUID();
  const common: Record<string, unknown> = {
    spaceId: id("space"),
    organizationId: id("space"),
    botId: id("legal"),
    userId: id("M"),
    threadId: id("private"),
    sourceThreadId: id("private"),
    messageId: id("old-message"),
    sourceMessageId: id("old-message"),
    threadMessageId: id("old-message"),
    runId: id("run"),
    computerId: id("reference-computer"),
    externalConversationId: id("reference-external"),
    documentId: id("reference-memory"),
    artifactId: id("artifact"),
    ownerUserId: id("M"),
    actorUserId: id("M"),
    readerUserId: id("T"),
    readerRole: "owner",
    feature: "email",
    day: "2026-11-16",
    expiresAt: new Date("2026-11-16T23:00:00Z"),
    // Memoria fase 2: practice work and episodes belong to a practice of the company.
    practiceId: id("reference-practice"),
    // Koala fork, team (21/11/2026): a chat's team is a team of the company.
    teamId: id("reference-team"),
  };
  const overrides: Record<string, Record<string, unknown>> = {
    computers: { id: common.computerId, kind: "fake" },
    external_conversations: { id: common.externalConversationId, provider: "slack" },
    memory_documents: { id: common.documentId, scope: "bot" },
    koala_chats_shares: { recipient: "user", userId: id("C") },
    koala_chat_guest_reviews: {
      userId: id("G"),
      openerId: id("M"),
      basis: "uncertain",
      suspendedAt: new Date("2026-11-16T12:00:00Z"),
    },
    koala_chats_exits: { userId: id("C") },
    koala_chats_changes: { kind: "created" },
    koala_person_calls: { userId: id("C") },
    koala_clients: { id: id("reference-client"), name: "Cliente inventato" },
    koala_practices: {
      id: common.practiceId,
      clientId: id("reference-client"),
      title: "Pratica inventata",
    },
    koala_memory_episodes: { kind: "action", origin: "agent" },
    koala_agent_teams: {
      id: common.teamId,
      name: "Team inventato",
      leaderBotId: common.botId,
      createdByName: "M",
    },
    // Koala fork, progetti (21/11/2026): a project names an agent or a team, never both.
    koala_project_agents: { teamId: null },
    // Memoria fase 5: a named approval of an action, and the pending id its run waited on.
    external_effects: { id: id("reference-effect") },
    user_devices: { id: id("reference-device"), platform: "ios" },
    device_invocations: { deviceId: id("reference-device"), effectId: id("reference-effect") },
    koala_pending_approvals: {
      id: `kp_${createHash("sha256").update(id("reference-pending")).digest("hex").slice(0, 32)}`,
      effectId: id("reference-effect"),
      kind: "tool",
      subjectVersion: "0".repeat(64),
    },
    koala_installation_proposals: {
      kind: "plugin",
      source: "https://inventato.invalid/plugin",
      botId: common.botId,
    },
    koala_procedure_versions: {
      spaceId: common.spaceId,
      organizationId: null,
      name: "procedura-inventata",
      content: "",
      contentSha256: "0".repeat(64),
      change: "create",
      status: "proposed",
      origin: "agent",
      version: 1,
    },
    koala_work_loops: {
      kind: "agent",
      executorKind: "agent",
      executorId: "agente-inventato",
      evaluatorKind: "code",
      evaluatorId: "codice-inventato",
      goal: 1,
      baseline: 0,
      best: 0,
      status: "running",
    },
    koala_outcomes: { kind: "client_document", artifactHash: "-", artifactId: id("artifact") },
    koala_work_events: {
      category: "job",
      event: "job.queued",
      subjectKind: "run",
      actorKind: "system",
    },
    koala_approvals: {
      subjectKind: "action",
      subjectId: id("reference-effect"),
      subjectVersion: "0".repeat(64),
      decision: "approved",
      approverName: "Persona inventata",
      channel: "chat",
    },
    // Koala fork, livelli: the level a run reached through its tools.
    koala_run_levels: { level: "riservato" },
    // Koala fork, memoria: ricerca unica: a piece of a chat message names its chat and its place.
    koala_memory_pieces: { deposit: "chat", seq: 1 },
    // Koala fork, memoria: lo scrittore unico: one pass of the writer over a chat.
    koala_memory_writer_passes: { outcome: "nothing" },
  };
  async function insert(table: string) {
    const columns = await owner.query<{ name: string; type: string; required: boolean }>(
      `
      SELECT a.attname AS name,format_type(a.atttypid,a.atttypmod) AS type,
        a.attnotnull AND d.oid IS NULL AS required FROM pg_attribute a
      JOIN pg_class c ON c.oid=a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
      WHERE c.oid=$1::regclass AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum`,
      [table],
    );
    const values: Record<string, unknown> = {};
    for (const column of columns.rows) {
      if (!column.required && !references.includes(column.name)) continue;
      values[column.name] =
        overrides[table]?.[column.name] ??
        common[column.name] ??
        (column.type === "jsonb"
          ? "{}"
          : column.type.endsWith("[]")
            ? []
            : /^(integer|bigint|double)/.test(column.type)
              ? 1
              : column.type.startsWith("timestamp")
                ? new Date()
                : column.type === "boolean"
                  ? false
                  : id(`reference-${seed}-${table}-${column.name}`));
    }
    Object.assign(
      values,
      Object.fromEntries(
        Object.entries(overrides[table] ?? {}).filter(([name]) =>
          columns.rows.some((column) => column.name === name),
        ),
      ),
    );
    const names = Object.keys(values);
    await owner.query(
      `INSERT INTO ${escapeIdentifier(table)} (${names.map(escapeIdentifier).join(",")})
      VALUES (${names.map((_, index) => `$${index + 1}`).join(",")}) ON CONFLICT DO NOTHING`,
      Object.values(values),
    );
  }
  for (const table of [
    "computers",
    "external_conversations",
    "memory_documents",
    "model_credit_accounts",
    "koala_clients",
    "koala_practices",
    "koala_agent_teams",
    "external_effects",
    "user_devices",
  ])
    await insert(table);
  const tables = await owner.query<{ table_name: string; columns: string[] }>(
    `
    SELECT table_name,array_agg(column_name::text ORDER BY column_name) AS columns
    FROM information_schema.columns WHERE table_schema='public' AND column_name=ANY($1::text[])
      AND table_name<>'bot_email_messages' GROUP BY table_name ORDER BY table_name`,
    [references],
  );
  const fixtures = [];
  for (const row of tables.rows) {
    const values = row.columns.map((column) => common[column]);
    const predicate = row.columns
      .map((column, index) => `${escapeIdentifier(column)}=$${index + 1}`)
      .join(" OR ");
    const query = `SELECT count(*)::int AS count FROM ${escapeIdentifier(row.table_name)} WHERE ${predicate}`;
    if (!(await owner.query(query, values)).rows[0].count) await insert(row.table_name);
    if (row.table_name === "routines") {
      // Unattended routines cannot reference a personal chat: the database rewrites their target.
      const result = await owner.query('SELECT "threadId" FROM routines WHERE "spaceId"=$1', [
        id("space"),
      ]);
      if (result.rows.length !== 1 || result.rows[0].threadId !== id("primary"))
        throw new Error("Routine did not move to agent activity");
      continue;
    }
    fixtures.push({ table: row.table_name, query, values });
  }
  return fixtures;
}
