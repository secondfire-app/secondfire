import { AsyncLocalStorage } from "node:async_hooks";
import { createHmac } from "node:crypto";
import { KOALA_ACCESS_ROW_SECURITY_MODELS } from "@rakazo/contracts";
import { getLogger } from "@rakazo/logging";
import type { Pool, PoolClient } from "pg";
import type { PrismaClient } from "../generated/prisma/client.js";
import { Prisma } from "../generated/prisma/client.js";
import { withTransactionRetry } from "./transaction-retry.js";

/**
 * Who a database operation runs for. Row-level security policies read the
 * matching `app.*` settings on the connection that runs the statement.
 *
 * - `tenant`: rows are limited to one Space (and, for user-owned rows, one user).
 * - `system`: an explicit, named bypass for work that legitimately spans
 *   tenants (job dispatch, reconcilers, webhooks before they resolve a tenant).
 *
 * Without a context, protected tables return no rows and reject writes.
 */
export type DbContext =
  | {
      kind: "tenant";
      spaceId: string;
      userId: string;
      /**
       * Koala fork: the practices (pratiche) a background job, routine or helper was given.
       * Absent for a person's own request; an empty list sees no practice at all.
       */
      workPractices?: readonly string[];
    }
  | { kind: "system"; reason: string };

const storage = new AsyncLocalStorage<DbContext>();

type KoalaAccessSubject = { spaceId: string; userId: string; botId?: string; runId?: string };
const accessSubject = new AsyncLocalStorage<KoalaAccessSubject>();
/** Retain the audience when a nested operation needs the system connection. */
export function withKoalaAccessSubject<T>(subject: KoalaAccessSubject, work: () => T): T {
  return accessSubject.run(
    {
      spaceId: subject.spaceId,
      userId: subject.userId,
      botId: subject.botId,
      runId: subject.runId,
    },
    work,
  );
}
/** Internal model reads retain the active run and its recipients, including during system reads. */
export function withKoalaModelSubject<T>(subject: KoalaAccessSubject, work: () => T): T {
  const active = accessSubject.getStore();
  if (!active) return withKoalaAccessSubject(subject, work);
  if (active.spaceId !== subject.spaceId || active.userId !== subject.userId)
    throw new Error("Il modello appartiene a un altro contesto di lavoro.");
  if (subject.botId && active.botId !== subject.botId) {
    if (active.botId) throw new Error("Il modello appartiene a un altro agente.");
    return withKoalaAccessSubject({ ...active, botId: subject.botId }, work);
  }
  return work();
}
export function readKoalaCompanyModels<T>(
  subject: KoalaAccessSubject,
  reason: string,
  work: () => T | PromiseLike<T>,
): Promise<T> {
  return withKoalaModelSubject(subject, () => runAsSystem(reason, work));
}
export function currentDbContext(): DbContext | undefined {
  return storage.getStore();
}

export function runAsTenant<T>(
  tenant: { spaceId: string; userId: string; workPractices?: readonly string[] },
  fn: () => T | PromiseLike<T>,
): Promise<T> {
  // A nested call for the same person keeps the narrower practice scope of the work around it.
  const outer = storage.getStore();
  const workPractices =
    tenant.workPractices ??
    (outer?.kind === "tenant" && outer.spaceId === tenant.spaceId && outer.userId === tenant.userId
      ? outer.workPractices
      : undefined);
  return within(
    {
      kind: "tenant",
      spaceId: tenant.spaceId,
      userId: tenant.userId,
      ...(workPractices ? { workPractices: [...workPractices] } : {}),
    },
    fn,
  );
}

/**
 * Run `fn` across tenants. Each call is an audited bypass of row-level
 * security, so name why: `grep -rn "runAsSystem("` lists every one.
 */
export function runAsSystem<T>(reason: string, fn: () => T | PromiseLike<T>): Promise<T> {
  return within({ kind: "system", reason }, fn);
}

/**
 * The same client with every call run as an explicit system context, for test
 * fixtures and assertions that have no request or job around them. Code under
 * test keeps the context its request or job gives it.
 */
export function asSystem<T extends object>(client: T, reason = "test fixture"): T {
  return new Proxy(client, {
    get(target, key) {
      const value = Reflect.get(target, key);
      // A synchronous accessor that reads no rows; wrapping it would hand back a promise.
      if (key === "$contentEncryption") return value;
      if (typeof value === "function") {
        return (...args: unknown[]) =>
          runAsSystem(reason, () => Reflect.apply(value, target, args));
      }
      if (value && typeof value === "object") return asSystem(value, reason);
      return value;
    },
  });
}

type SqlClient = Pick<PrismaClient, "$queryRaw">;

/**
 * runAsSystem for a step inside an interactive transaction a tenant opened: the
 * transaction's connection keeps the settings it was checked out with, so this
 * turns the bypass on for `fn` and back afterwards. Name why, as for runAsSystem.
 */
export async function runAsSystemInTransaction<T>(
  tx: SqlClient,
  reason: string,
  fn: () => Promise<T>,
): Promise<T> {
  const [previous] = await tx.$queryRaw<
    Array<{ bypass: string | null; key: string | null; login: string }>
  >`SELECT current_setting('app.rls_bypass', true) AS bypass,
      current_setting('app.rls_bypass_key', true) AS key, session_user AS login`;
  const restore = () =>
    tx.$queryRaw`SELECT set_config('app.rls_bypass', ${previous?.bypass ?? "off"}, true),
      set_config('app.rls_bypass_key', ${previous?.key ?? ""}, true)`;
  await tx.$queryRaw`SELECT set_config('app.rls_bypass', 'on', true),
    set_config('app.rls_bypass_key', ${bypassKeys.get(previous?.login ?? "") ?? ""}, true)`;
  let result: T;
  try {
    result = await within({ kind: "system", reason }, fn);
  } catch (error) {
    // A failed statement aborts the transaction, which drops the local setting anyway.
    await restore().catch(() => undefined);
    throw error;
  }
  await restore();
  return result;
}

// Prisma operations are lazy and start when awaited. Await inside the scope so
// an operation returned from `fn` still runs with this context.
function within<T>(context: DbContext, fn: () => T | PromiseLike<T>): Promise<T> {
  return storage.run(context, async () => await fn());
}

export const ROW_SECURITY_MODELS: ReadonlySet<string> = new Set([
  "KoalaUseResourceOrigin",
  "koala_use_file_cleanup",
  "koala_use_file_writes",
  "koala_use_wake_origins",
  ...KOALA_ACCESS_ROW_SECURITY_MODELS,
  "koala_chats",
  "koala_chats_shares",
  "koala_chat_guest_reviews",
  // Koala fork, agenti nella chat (21/11/2026).
  "koala_chats_agents",
  // Koala fork, chat nella barra (21/11/2026): pinned, archived and moved chats of each person.
  "koala_chats_places",
  // Koala fork, team (21/11/2026).
  "koala_chats_teams",
  "koala_agent_teams",
  "koala_agent_team_members",
  // Koala fork, progetti (21/11/2026).
  "koala_project_agents",
  "koala_project_pins",
  // Koala fork, koala dell'azienda (21/11/2026).
  "koala_space_looks",
  // Koala fork, file dei risultati in chat (22/11/2026).
  "koala_result_file_settings",
  // Koala fork, «Johnny segue questa chat» (22/11/2026).
  "koala_johnny_follows",
  "koala_officina_notices",
  // Koala fork, memoria: ricerca unica (23/11/2026): the pieces of memory and their index state.
  "koala_memory_pieces",
  "koala_memory_index_chats",
  "koala_chats_exits",
  "koala_chats_reads",
  "koala_chats_changes",
  "koala_chats_response_features",
  "koala_chats_run_features",
  "koala_chats_artifacts",
  "koala_chats_installation",
  "koala_chats_summaries",
  "koala_chats_role_periods",
  "ExternalEffect",
  "ModelCreditEntry",
  "BillingAuditEvent",
  "ComputerAllowanceGrant",
  "MediaCharge",
  "PushRegistration",
  "CallPushDevice",
  "WorkActivityToken",
  "WorkActivityStartToken",
  "EmailSend",
  "Thread",
  "ThreadRead",
  "Message",
  "PrunedMessageNonce",
  "Event",
  "MemoryDocument",
  "MemoryReceipt",
  "MeetingSession",
  "MeetingAllowanceUse",
  "MeetingCalendarAuthorization",
  "MeetingCalendarBooking",
  "MeetingCalendarConnection",
  "MeetingCalendarRule",
  "NativeCalendarRequest",
  "DeviceGrant",
  "DeviceInvocation",
  "AiDataDecline",
  "OauthClient",
  "OauthRefreshToken",
  "OauthAccessToken",
  "Jwks",
  "MemoryRevision",
  "Artifact",
  "Secret",
  "BotSecret",
  "OrganizationLogin",
  "OrganizationLoginGrant",
  "VaultCredential",
  "VaultCredentialBot",
  "VaultCredentialLimit",
  "AgentSecret",
  "UserModelCredential",
  "OrganizationModelConnection",
  "KoalaCompanyModel",
  "koala_installation_proposals",
  "koala_level_grants",
  "koala_level_resources",
  "koala_levels_audit",
  "koala_operational_delegations",
  "koala_permission_revisions",
  "koala_postiz_profiles",
  "koala_shared_attachments",
  "koala_shared_knowledge",
  "koala_shared_versions",
  "UserVoiceCredential",
  "TrustedLinkSite",
  "FeedbackReport",
  "PaymentWallet",
  "Purchase",
  "SpendingLimit",
  "Payment",
  "TaughtSkill",
  "AgentSkill",
  "AgentSkillSpace",
  "CapabilityInstall",
  "CapabilityInstallSpace",
  "AgentImport",
  "Bot",
  "Run",
  "Task",
  "TaskCallback",
  "Routine",
  "Connection",
  "McpServer",
  "McpServerSpace",
  "McpOAuthSession",
  "ModelOAuthSession",
  "BotMcpServer",
  "Computer",
  "ComputerRun",
  "ComputerHomeVersion",
  "HomeDeletionNotice",
  "Board",
  "Ticket",
  "TicketComment",
  "MessagingIdentity",
  "MessagingInstallation",
  "MessagingInstallSession",
  "MessagingOutbound",
  "ExternalConversation",
  "ExternalMessage",
  "SteeringMessage",
  "UsageRecord",
  "SpeechAllowance",
  "SpeechCost",
  "ScratchpadItem",
  "BotEmailMessage",
  "BotEmailSend",
  "ActionApprovalRule",
  "SpaceModelRoleChoice",
  "SpaceSettingOverride",
  "UserModelRoleChoice",
  "ChatModelPreference",
  "AwaySummaryRead",
  "UserModelPreference",
  "UserVoicePreference",
  "UserActionApprovalRule",
  "UserActionAutoReviewPreference",
  "SecurityEvent",
  "AuditEvent",
  "Page",
  "PageVersion",
  "ConsultantAccount",
  "ConsultantAssignment",
  "ConsultantInvite",
  "ConsultantShare",
  "ConsultantComment",
  "ConsultantRead",
  // Koala fork: raw-SQL tables without a Prisma model, listed by table name.
  "koala_person_calls",
  "koala_model_decisions",
  "koala_checks",
  "koala_check_results",
  // Koala fork, memoria fase 2.
  "koala_clients",
  "koala_practices",
  "koala_practice_members",
  "koala_practice_work",
  "koala_sources",
  "koala_source_versions",
  "koala_source_passages",
  "koala_memory_facts",
  "koala_memory_fact_events",
  "koala_memory_conflicts",
  "koala_memory_conflict_facts",
  "koala_memory_derivations",
  "koala_memory_links",
  "koala_memory_episodes",
  // Koala fork, custode della memoria.
  "koala_memory_keeper_settings",
  "koala_memory_keeper_runs",
  "koala_memory_keeper_requests",
  // Koala fork, memoria pulita: the trace of each cleaning and the documents past their cap.
  "koala_memory_cleanings",
  "koala_memory_cleaning_due",
  "koala_memory_search_terms",
  // Koala fork, memoria fase 5: named approvals and the pending ids work waits on.
  "koala_pending_approvals",
  "koala_approvals",
  "koala_procedure_versions",
  "koala_lessons",
  "koala_work_loops",
  "koala_work_loop_rounds",
  "koala_outcomes",
  "koala_exam_questions",
  "koala_work_events",
  // Koala fork, livelli di riservatezza.
  "koala_artifact_levels",
  "koala_artifact_level_events",
  "koala_level_rules",
  "koala_run_levels",
  // Koala fork, chat di pratica (20/11/2026).
  "koala_practice_messages",
  "koala_practice_requests",
  "koala_practice_chats",
  "koala_practice_invites",
  // Koala fork, Johnny (20/11/2026).
  "koala_support_agents",
  "koala_support_requests",
  "koala_support_people",
  // Koala fork, lettura dei siti web (21/11/2026).
  "koala_web_reading_settings",
  // Koala fork, Johnny revisore (21/11/2026).
  "koala_johnny_review_settings",
  "koala_johnny_reviews",
  "koala_johnny_review_checks",
  // Koala fork, memoria: «Risposta scritta in Chiedi alla memoria» (23/11/2026).
  "koala_memory_answer_settings",
  // Koala fork, memoria: lo scrittore unico, fase 1 (24/11/2026): the space switch, the queue of
  // the chats to read, the register of the passes and the agents' notes for the writer.
  "koala_memory_writer_settings",
  "koala_memory_writer_due",
  "koala_memory_writer_passes",
  "koala_memory_writer_notes",
  "koala_memory_writer_previews",
  // Koala fork, bacheca «Novità» (21/11/2026): one board for the installation, own read marks.
  "koala_news",
  "koala_news_reads",
  "koala_news_people",
  "PageImage",
  "PageGrant",
  "PageComment",
  "PageReaderState",
  "PageApp",
  "PageRevisionRequest",
]);

/**
 * Proves a system context to the database. The policies honour app.rls_bypass only
 * alongside this key, whose digest `pnpm db:migrate` stores where the runtime role
 * cannot read it, so SQL that runs for a tenant cannot turn the bypass on itself.
 * Derived from the runtime login's password, so it needs no setting of its own.
 */
export function rlsBypassKey(connectionString: string | undefined): string {
  const { password } = credentials(connectionString);
  return password ? createHmac("sha256", password).update("rakazo rls bypass").digest("hex") : "";
}

// As pg-connection-string reads them: query parameters win over the URL's userinfo, and a
// stray `%` is escaped first.
function credentials(connectionString: string | undefined): { user: string; password: string } {
  let normalized = connectionString ?? "";
  if (/ |%[^a-f0-9]|%[a-f0-9][^a-f0-9]/i.test(normalized))
    normalized = encodeURI(normalized).replace(/%25(\d\d)/g, "%$1");
  try {
    const url = new URL(normalized);
    return {
      user: url.searchParams.get("user") || decodeURIComponent(url.username),
      password: url.searchParams.get("password") || decodeURIComponent(url.password),
    };
  } catch {
    return { user: "", password: "" };
  }
}

// By login, for runAsSystemInTransaction, which only has the transaction's connection.
const bypassKeys = new Map<string, string>();

type Settings = [
  spaceId: string,
  userId: string,
  bypass: "on" | "off",
  bypassKey: string,
  workPractices: string,
  koalaSubject: string,
];

/** `scope:` plus the ids for background work; empty for a person's own request. */
export function koalaWorkPracticesSetting(workPractices: readonly string[] | undefined): string {
  return workPractices ? `scope:${workPractices.join(",")}` : "";
}

function settingsFor(context: DbContext | undefined, bypassKey: string): Settings {
  const subject = accessSubject.getStore();
  const encoded = subject ? JSON.stringify(subject) : "";
  if (context?.kind === "tenant")
    return [
      context.spaceId,
      context.userId,
      "off",
      "",
      koalaWorkPracticesSetting(context.workPractices),
      encoded,
    ];
  if (context?.kind === "system") return ["", "", "on", bypassKey, "", encoded];
  return ["", "", "off", "", "", encoded];
}

const SET_SESSION =
  "SELECT set_config('app.space_id', $1, false), set_config('app.user_id', $2, false), set_config('app.rls_bypass', $3, false), set_config('app.rls_bypass_key', $4, false), set_config('app.koala_work_practices', $5, false), set_config('app.vault_access_version', '1', false), set_config('app.koala_subject', $6, false)";
const applied = new WeakMap<PoolClient, string>();

async function applySettings(client: PoolClient, settings: Settings): Promise<void> {
  const key = settings.join("\u0000");
  // A new connection has none of the settings yet, the version included.
  if (applied.get(client) === key) return;
  // Forget the old value first: if this fails, the next checkout sets it again.
  applied.delete(client);
  await client.query(SET_SESSION, settings);
  applied.set(client, key);
}

/**
 * Give every connection checked out of `pool` the settings of the context that
 * asked for it, captured when `connect` is called (the callback of a queued
 * checkout can run in whichever request released the connection). A
 * connection only gets a round trip when its settings change, and a checkout
 * with no context clears what an earlier one left behind.
 */
export function installDbContext(pool: Pool): void {
  const { connectionString } = pool.options;
  const bypassKey = rlsBypassKey(connectionString);
  if (bypassKey) bypassKeys.set(credentials(connectionString).user, bypassKey);
  type ConnectCallback = (
    err: Error | undefined,
    client: PoolClient | undefined,
    done: (release?: unknown) => void,
  ) => void;
  const originalConnect = pool.connect.bind(pool) as {
    (): Promise<PoolClient>;
    (callback: ConnectCallback): void;
  };

  function connect(): Promise<PoolClient>;
  function connect(callback: ConnectCallback): void;
  function connect(callback?: ConnectCallback): Promise<PoolClient> | undefined {
    const settings = settingsFor(storage.getStore(), bypassKey);
    if (!callback) {
      return originalConnect().then(async (client) => {
        try {
          await applySettings(client, settings);
          return client;
        } catch (error) {
          client.release(error as Error);
          throw error;
        }
      });
    }
    originalConnect((err, client, done) => {
      if (err || !client) return callback(err, client, done);
      applySettings(client, settings).then(
        () => callback(undefined, client, done),
        (error: Error) => {
          done(error);
          callback(error, undefined, () => undefined);
        },
      );
    });
  }

  pool.connect = connect as Pool["connect"];
}

const LOCAL_SETTINGS = (settings: Settings) =>
  Prisma.sql`SELECT set_config('app.space_id', ${settings[0]}, true), set_config('app.user_id', ${settings[1]}, true), set_config('app.rls_bypass', ${settings[2]}, true), set_config('app.rls_bypass_key', ${settings[3]}, true), set_config('app.koala_work_practices', ${settings[4]}, true), set_config('app.vault_access_version', '1', true), set_config('app.koala_subject', ${settings[5]}, true)`;

// A wrapped read keeps the pool's checkout timeout and no run limit it did not
// have before, instead of Prisma's 2s/5s transaction defaults.
export const WRAPPED_OPERATION_OPTIONS = { maxWait: 10_000, timeout: 300_000 };

type InternalParams = { transaction?: { kind?: string }; dataPath?: unknown[] };
type RuntimeDataModel = { models: Record<string, { fields: Array<{ name: string }> }> };
type Where = Record<string, unknown>;

const LOGICAL = new Set(["AND", "OR", "NOT"]);

/**
 * The same filter as a findUnique `where`, for findFirst: compound unique keys
 * (`spaceId_name: { spaceId, name }`) become their fields. Undefined when the
 * shape is not recognised.
 */
function uniqueAsFilter(where: Where, fields: Set<string>): Where | undefined {
  const filter: Where = {};
  const compounds: Where[] = [];
  for (const [key, value] of Object.entries(where)) {
    if (fields.has(key) || LOGICAL.has(key)) filter[key] = value;
    else if (value && typeof value === "object" && !Array.isArray(value))
      compounds.push(value as Where);
    else return undefined;
  }
  if (!compounds.length) return filter;
  const and = filter.AND === undefined ? [] : Array.isArray(filter.AND) ? filter.AND : [filter.AND];
  return { ...filter, AND: [...and, ...compounds] };
}

const reportedMissing = new Set<string>();
const MAX_REPORTED = 500;

// The database already returns nothing here, so log once per call site to point
// at the missing runAsTenant / runAsSystem instead of an empty result.
function missingContext(model: string, operation: string): void {
  const error = new Error(`${model}.${operation} ran outside runAsTenant/runAsSystem`);
  const callSite = (error.stack ?? "")
    .split("\n")
    .slice(1)
    .filter((frame) => !/row-security|@prisma|node:internal/.test(frame))
    .slice(0, 3)
    .join("\n");
  const key = `${model}.${operation}\n${callSite}`;
  if (reportedMissing.has(key) || reportedMissing.size >= MAX_REPORTED) return;
  reportedMissing.add(key);
  getLogger().error("database access without a tenant or system context", error, {
    model,
    operation,
  });
}

/**
 * The call sites logged since the last call, cleared as they are returned. Test
 * runs fail on any, so a path that reaches a protected table without a context
 * is caught in CI instead of returning nothing in production.
 */
export function drainUnscopedDatabaseAccess(): string[] {
  const sites = [...reportedMissing];
  reportedMissing.clear();
  return sites;
}

/**
 * Covers the two cases where Prisma, not the caller, decides when a
 * connection is checked out, so the pool would see the wrong context:
 * - outside a transaction, Prisma batches `findUnique` calls from one tick and
 *   runs them on the next, so each one runs as the equivalent findFirst;
 * - a batch `$transaction([...])` starts on the next tick as well, so it is
 *   rejected inside a context; use an interactive transaction instead.
 */
export function withRowLevelSecurity(prisma: PrismaClient, bypassKey = ""): PrismaClient {
  const models = (prisma as unknown as { _runtimeDataModel?: RuntimeDataModel })._runtimeDataModel
    ?.models;
  const fieldSets = new Map<string, Set<string>>();
  const fieldsOf = (model: string) => {
    const fields = models?.[model]?.fields;
    if (!fields) return undefined;
    let set = fieldSets.get(model);
    if (!set) {
      set = new Set(fields.map((field) => field.name));
      fieldSets.set(model, set);
    }
    return set;
  };
  return prisma.$extends({
    query: {
      async $allOperations({ model, operation, args, query, ...rest }) {
        const internal = (rest as { __internalParams?: InternalParams }).__internalParams;
        const transaction = internal?.transaction;
        // A lone statement that lost a deadlock changed nothing, so it can run again; a
        // transaction's statements are retried by whoever opened the transaction.
        const run = () => (transaction ? query(args) : withTransactionRetry(() => query(args)));
        const context = storage.getStore();
        if (!context) {
          if (model && ROW_SECURITY_MODELS.has(model)) missingContext(model, operation);
          return run();
        }
        if (transaction?.kind === "batch") {
          throw new Error(
            "Batch $transaction([...]) cannot carry a database context; use an interactive transaction",
          );
        }
        if (transaction || (operation !== "findUnique" && operation !== "findUniqueOrThrow")) {
          return run();
        }
        // Prisma would batch this with other findUnique calls of the same tick and
        // run them all in whichever context came first. findFirst runs at once,
        // in this one, with the same plan.
        const fields = model ? fieldsOf(model) : undefined;
        const where = (args as { where?: Where }).where;
        const filter =
          fields && where && !internal?.dataPath?.length && uniqueAsFilter(where, fields);
        if (model && filter) {
          const delegate = Reflect.get(prisma, model[0]!.toLowerCase() + model.slice(1));
          const first = operation === "findUnique" ? "findFirst" : "findFirstOrThrow";
          return withTransactionRetry(
            () =>
              Reflect.apply(delegate[first], delegate, [
                { ...args, where: filter },
              ]) as Promise<unknown>,
          );
        }
        // Fluent relation reads (`findUnique(...).messages()`) keep Prisma's own
        // shape, so they run in a short transaction that sets the context first.
        return withTransactionRetry(async () => {
          const [, result] = await prisma.$transaction(
            [prisma.$executeRaw(LOCAL_SETTINGS(settingsFor(context, bypassKey))), query(args)],
            WRAPPED_OPERATION_OPTIONS as never,
          );
          return result;
        });
      },
    },
  }) as unknown as PrismaClient;
}
