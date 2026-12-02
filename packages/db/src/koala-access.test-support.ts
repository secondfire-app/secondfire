import { KOALA_HIDDEN_ACCESS } from "@rakazo/contracts";

const configured = new WeakMap<object, object>();

/** Explicit owner/full-access precondition for existing non-permission unit fixtures.
 * Security behavior is exercised against PostgreSQL, never through this fixture.
 * Only the new permission reads are answered here; existing SQL mocks keep their behavior.
 */
export function withKoalaFullAccessFixture<T extends object>(client: T): T {
  const existing = configured.get(client);
  if (existing) return existing as T;
  const raw = Reflect.get(client, "$queryRaw");
  const fileLeases = new Map<unknown, unknown>();
  const query = (sql: TemplateStringsArray, ...values: unknown[]) => {
    const text = Array.isArray(sql) ? sql.join("?") : "";
    if (text.includes("FROM koala_permission_revisions"))
      return Promise.resolve([{ revision: 1n }]);
    if (text.includes("FROM koala_shared_knowledge")) return Promise.resolve([]);
    if (text.includes("SELECT koala_levels_internal_member"))
      return Promise.resolve([{ ok: true }]);
    if (text.includes('AS thread,t."historyCompactionGeneration" AS generation'))
      return Promise.resolve([
        { thread: "primary-thread", generation: 0, readers: [values.at(-3)] },
      ]);
    if (text.includes("messages_allowed AS") && text.includes("SELECT a.id FROM artifacts"))
      return Promise.resolve(
        ((values.find(Array.isArray) as string[]) ?? []).map((id) => ({ id })),
      );
    if (text.includes("koala_retains_quarantined_machine"))
      return Promise.resolve([{ retained: false }]);
    // Existing non-permission fixtures model a common primary conversation.
    if (text.includes("koala_use_metadata_context")) return Promise.resolve([{ enabled: true }]);
    if (text.includes("JOIN koala_chats_access_rows") && text.includes("a.full_history"))
      return Promise.resolve([]);
    if (text.includes('AS "sourceThreadId"') && text.includes("FROM runs r JOIN threads t")) {
      return Promise.resolve([
        {
          spaceId: values[1],
          botId: values[3] ?? "bot-1",
          sourceThreadId: "primary-thread",
          sourceRunId: values[0],
          internalAudience: true,
          personal: false,
          chatScoped: false,
        },
      ]);
    }
    if (text.includes("INSERT INTO koala_use_file_writes")) {
      if (fileLeases.has(values[0])) return Promise.resolve([]);
      fileLeases.set(values[0], values[5]);
      return Promise.resolve([{ token: values[5] }]);
    }
    if (text.includes("AS valid FROM koala_use_file_writes"))
      return Promise.resolve([{ valid: fileLeases.get(values[1]) === values[0] }]);
    if (text.includes("DELETE FROM koala_use_file_writes")) {
      if (fileLeases.get(values[0]) === values[1]) fileLeases.delete(values[0]);
      return Promise.resolve([]);
    }
    if (text.includes("UPDATE koala_use_file_cleanup")) return Promise.resolve([]);
    if (text.includes("SELECT requested.id FROM unnest"))
      return Promise.resolve((values[0] as string[]).map((id) => ({ id })));
    if (text.includes("koala_use_file_computer")) return Promise.resolve([{ id: values[0] }]);
    if (text.includes("count(*)>1 AS shared FROM space_members"))
      return Promise.resolve([{ shared: false }]);
    if (text.includes("FROM koala_use_origins o") || text.includes("UPDATE koala_use_origins"))
      return Promise.resolve([]);
    if (text.includes("koala_use_file_lock") || text.includes("DELETE FROM koala_use_origins"))
      return Promise.resolve([]);
    if (text.includes("koala_use_lock_origin")) return Promise.resolve([]);
    if (text.includes("SELECT koala_use_thread_private"))
      return Promise.resolve([{ private: false }]);
    if (text.includes("koala_use_hidden_items") || text.includes("INSERT INTO koala_use_origins"))
      return Promise.resolve([]);
    if (
      text.includes("koala_effective_bot_access(b.id") ||
      text.includes("SELECT b.id, a.access FROM koala_effective_bot_access_rows")
    ) {
      const access = {
        ...KOALA_HIDDEN_ACCESS,
        level: "full",
        reason: "owner",
        boundaries: {
          mode: "act",
          email: true,
          files: true,
          computer: true,
          instructions: true,
          memory: true,
          activity: true,
        },
      };
      const ids = values.find(Array.isArray) as string[] | undefined;
      return Promise.resolve(ids ? ids.map((id) => ({ id, access })) : [{ access }]);
    }
    if (/SELECT id FROM (bots|chat_groups|threads) WHERE id\s*=\s*ANY/.test(text)) {
      return Promise.resolve((values[0] as string[]).map((id) => ({ id })));
    }
    if (text.includes("SELECT thread_id AS id FROM koala_chats_access_rows")) {
      return Promise.resolve((values.find(Array.isArray) as string[]).map((id) => ({ id })));
    }
    if (text.includes('SELECT DISTINCT "userId" FROM unnest')) {
      return Promise.resolve((values[0] as string[]).map((userId) => ({ userId })));
    }
    if (text.includes("AS allowed FROM threads")) return Promise.resolve([{ allowed: true }]);
    if (
      text.includes("SELECT CASE WHEN kind='primary'") ||
      text.includes("koala_chats_can_write_artifact_family")
    )
      return Promise.resolve([{ allowed: true }]);
    if (text.includes("AS personal,koala_can_write_thread"))
      return Promise.resolve([{ personal: false, allowed: true }]);
    if (text.includes("SELECT koala_company_role")) return Promise.resolve([{ role: "owner" }]);
    if (text.includes("koala_can_see_memory_folder") && text.includes("AS allowed"))
      return Promise.resolve([{ allowed: true, denied: [] }]);
    if (text.includes("SELECT DISTINCT folder") && text.includes("koala_can_see_memory_folder"))
      return Promise.resolve([]);
    if (
      text.includes("AS visible") &&
      (text.includes("koala_can_see_thread") ||
        text.includes("koala_can_read_thread") ||
        text.includes("koala_chats_thread_space"))
    )
      return Promise.resolve([{ visible: true, writable: true }]);
    if (typeof raw !== "function")
      throw new Error("Unit fixture has no handler for this SQL query");
    return Reflect.apply(raw, client, [sql, ...values]);
  };
  Reflect.set(client, "$queryRaw", Object.assign(query, raw));
  // A few original fixtures synthesize every property through a Proxy getter and ignore sets.
  const result =
    Reflect.get(client, "$queryRaw") === query
      ? client
      : new Proxy(client, {
          get(target, key, receiver) {
            return key === "$queryRaw" ? query : Reflect.get(target, key, receiver);
          },
        });
  if (typeof Reflect.get(client, "$executeRaw") !== "function") {
    Reflect.set(client, "$executeRaw", async (sql: TemplateStringsArray) => {
      if (sql.join("?").includes("INSERT INTO koala_chats_run_features")) return 0;
      throw new Error("Unit fixture has no handler for this SQL mutation");
    });
  }
  const transaction = Reflect.get(client, "$transaction");
  const wrapped =
    typeof transaction === "function"
      ? Object.assign(
          (work: unknown, ...options: unknown[]) =>
            Reflect.apply(transaction, client, [
              typeof work === "function"
                ? (tx: object) => work(withKoalaFullAccessFixture(tx))
                : work,
              ...options,
            ]),
          transaction,
        )
      : async (work: (tx: T) => unknown) => work(withKoalaFullAccessFixture(client));
  // Plain fixtures retain their identity and can still override the transaction in individual tests.
  if (result === client && typeof Reflect.get(client, "$extends") !== "function") {
    Reflect.set(client, "$transaction", wrapped);
    if (Reflect.get(client, "$transaction") === wrapped) {
      configured.set(client, client);
      return client;
    }
  }
  // Prisma extensions may forward writes to their underlying client. Keep its transaction intact.
  const proxy: T = new Proxy(result, {
    get(target, key, receiver) {
      return key === "$transaction" ? wrapped : Reflect.get(target, key, receiver);
    },
  });
  configured.set(client, proxy);
  configured.set(proxy, proxy);
  return proxy;
}
