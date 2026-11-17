import type { AccountExportRecord, Actor, KoalaUseArchiveSkipped } from "@rakazo/contracts";
import { KOALA_USE_ARCHIVE_KINDS, KOALA_USE_ARCHIVE_TITLE } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { createKoalaChatsService, koalaUseCommonLabel, runAsSystem } from "@rakazo/db";

type Space = {
  spaceId: string;
  ids: Map<string, string>;
  bots: Map<string, { id: string }>;
};
type Kind = KoalaUseArchiveSkipped[number]["kind"];
type State = {
  skipped: Set<string>;
  archives: Map<string, string>;
  artifacts: Array<{ id: string; botId: string; threadId: string }>;
};
const privatePath = /^koala-use\/[^/]+\/(.*)$/;

/** Import preserves private ownership; missing agents are reported, never silently made common. */
export class KoalaUseArchiveImport {
  private shared: Promise<boolean> | undefined;
  private states = new WeakMap<Space, State>();
  private counts = new Map<Kind, number>();
  private state(space: Space) {
    let value = this.states.get(space);
    if (!value) {
      value = { skipped: new Set(), archives: new Map(), artifacts: [] };
      this.states.set(space, value);
    }
    return value;
  }
  private multiPerson(db: PrismaClient, actor: Actor) {
    // New imported spaces initially contain only their importer. Use the receiving company,
    // before import creates those spaces, so inviting N later cannot expose T's private data.
    this.shared ??= runAsSystem("read receiving company size for archive privacy", async () =>
      Boolean(await koalaUseCommonLabel(db, actor)),
    );
    return this.shared;
  }
  result() {
    const koalaUseSkipped = [...this.counts].map(([kind, count]) => ({
      kind,
      count,
      reason: "agent_missing" as const,
    }));
    return koalaUseSkipped.length ? { koalaUseSkipped } : {};
  }
  private skip(space: Space, id: string, kind?: Kind) {
    this.state(space).skipped.add(id);
    if (kind) this.counts.set(kind, (this.counts.get(kind) ?? 0) + 1);
  }
  private async destination(
    db: PrismaClient,
    actor: Actor,
    space: Space,
    botId: string,
    sourceThreadId: string | null,
  ) {
    const mapped = sourceThreadId ? space.ids.get(sourceThreadId) : undefined;
    if (mapped) {
      const [chat] = await runAsSystem(
        "resolve an imported private chat within the receiving account",
        () => db.$queryRaw<Array<{ allowed: boolean }>>`
        SELECT true AS allowed FROM koala_chats WHERE "threadId"=${mapped}
          AND "spaceId"=${space.spaceId} AND "botId"=${botId} AND "ownerUserId"=${actor.userId} AND kind='personal'`,
      );
      if (chat?.allowed) return { threadId: mapped, recovered: false };
    }
    const state = this.state(space);
    let threadId = state.archives.get(botId);
    if (!threadId) {
      const scope = { spaceId: space.spaceId, userId: actor.userId };
      const chats = createKoalaChatsService(db);
      const chat = await chats.create(scope, { botId, clientNonce: `koala-use-import:${botId}` });
      threadId = chat.threadId;
      await chats.rename(scope, { threadId, title: KOALA_USE_ARCHIVE_TITLE });
      state.archives.set(botId, threadId);
    }
    return { threadId, recovered: true };
  }
  private origin(
    db: PrismaClient,
    space: Space,
    kind: Kind,
    id: string,
    botId: string,
    threadId: string,
  ) {
    return runAsSystem(
      "restore private archive provenance after authorized import",
      () => db.$executeRaw`
      INSERT INTO koala_use_origins (kind,"itemId","spaceId","botId","sourceThreadId","chatScoped")
      VALUES (${kind},${id},${space.spaceId},${botId},${threadId},true)
      ON CONFLICT (kind,"itemId") DO UPDATE SET "botId"=EXCLUDED."botId",
        "sourceThreadId"=EXCLUDED."sourceThreadId","chatScoped"=true`,
    );
  }
  async record(
    db: PrismaClient,
    actor: Actor,
    space: Space,
    record: AccountExportRecord,
    write: (record: AccountExportRecord) => Promise<void>,
  ) {
    const state = this.state(space);
    if (record.type === "memory_revision" && state.skipped.has(record.documentId)) {
      this.skip(space, record.id);
      return;
    }
    if (record.type === "ticket_comment" && state.skipped.has(record.ticketId)) {
      this.skip(space, record.id, "comment");
      return;
    }
    const origin = "koalaUseOrigin" in record ? record.koalaUseOrigin : undefined;
    if (!origin) return write(record);
    if (!(await this.multiPerson(db, actor))) {
      // The approved solo-company behavior is the original common import, without archive chats.
      return write(record);
    }
    const kind = KOALA_USE_ARCHIVE_KINDS[record.type as keyof typeof KOALA_USE_ARCHIVE_KINDS];
    const bot = origin.botId ? space.bots.get(origin.botId) : undefined;
    if (!bot) {
      this.skip(space, record.id, kind);
      // Keep the parser's artifact entry bookkeeping, but discard its bytes before storage.
      if (record.type === "artifact") await write(record);
      return;
    }
    const target = await this.destination(db, actor, space, bot.id, origin.threadId);
    let next = record;
    if (record.type === "memory_document") {
      const relative = record.path.match(privatePath)?.[1] ?? record.path;
      const name = target.recovered ? `imported/${record.id}/${relative}` : relative;
      next = {
        ...record,
        path: `koala-use/${Buffer.from(target.threadId).toString("base64url")}/${name}`,
      };
    }
    await write(next);
    const id = space.ids.get(record.id);
    if (!id) throw new Error("Imported private record is missing its identifier");
    if (kind === "artifact") state.artifacts.push({ id, botId: bot.id, threadId: target.threadId });
    else await this.origin(db, space, kind, id, bot.id, target.threadId);
  }
  skipArtifact(space: Space, sourceId: string) {
    return this.state(space).skipped.has(sourceId);
  }
  async finishArtifacts(db: PrismaClient, space: Space) {
    for (const row of this.state(space).artifacts) {
      if (await db.artifact.findUnique({ where: { id: row.id }, select: { id: true } })) {
        await this.origin(db, space, "artifact", row.id, row.botId, row.threadId);
        // Screen downloads use the chat attachment policy as well as worker provenance.
        // An orphan attachment has no imported message that could establish this binding.
        await runAsSystem(
          "bind an imported private attachment to its destination chat",
          () => db.$executeRaw`
          INSERT INTO koala_chats_artifacts ("threadId","artifactId") VALUES (${row.threadId},${row.id})
          ON CONFLICT ("artifactId","threadId") DO NOTHING`,
        );
      }
    }
  }
}
