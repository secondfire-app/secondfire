import { koalaUsePromote, koalaUseReadPromotion, runAsSystem } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { koalaUsePrepareConsent } from "./koala-use-consent.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolRequest } from "./runs/tools/run-tool-request.js";
import { addScratchpadItemFromTool } from "./tasks/scratchpad-tools.js";
import { commentTicket, createTicket } from "./tasks/ticket-tools.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala review: publication always requires human consent", () => {
  let f: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  const worker = <T>(action: () => Promise<T>) =>
    runAsSystem("test explicit publication from common chats", action);
  const source = () => ({ ...f.runs.N, runId: f.runs.N.id });
  const current = (common: "primary" | "everyone") => {
    const run = common === "primary" ? f.runs.automatic : f.runs.M2;
    return {
      deps: { prisma: f.db, memory: new MarkdownMemoryStore(f.db) },
      run,
      runId: run.id,
      bot: { id: f.id("bot"), name: "Invented agent" },
      thread: { id: run.threadId },
      context: {
        ...run,
        runId: run.id,
        operationId: "review",
        traceId: "review",
        signal: AbortSignal.timeout(20_000),
      },
    } as unknown as RunContext;
  };
  beforeAll(async () => {
    f = await createKoalaUseFixture();
    await f.owner.query(
      'INSERT INTO messages (id,"threadId",seq,role,blocks,"authorUserId","botId") VALUES ($1,$2,1,\'user\',\'[{"kind":"text","text":"Invented request"}]\',$3,$4)',
      [f.id("primary-source"), f.id("primary"), f.id("M"), f.id("bot")],
    );
    await f.owner.query("UPDATE runs SET trigger='user',\"sourceMessageId\"=$1 WHERE id=$2", [
      f.id("primary-source"),
      f.runs.automatic.id,
    ]);
    await f.owner.query(
      'INSERT INTO koala_chats_shares (id,"spaceId","threadId",recipient) VALUES ($1,$2,$3,\'everyone\')',
      [f.id("everyone"), f.id("space"), f.runs.M2.threadId],
    );
    await f.owner.query(
      'INSERT INTO koala_chats_shares (id,"spaceId","threadId",recipient,"userId") VALUES ($1,$2,$3,\'user\',$4)',
      [f.id("n-to-m"), f.id("space"), f.runs.N.threadId, f.id("M")],
    );
  }, 120_000);
  afterAll(async () => {
    await f?.cleanup();
  });
  async function saved(kind: "scratchpad" | "ticket" | "comment") {
    const deps = { prisma: f.db };
    if (kind === "scratchpad") {
      const value = await addScratchpadItemFromTool(deps, {
        ...source(),
        title: "N's private note",
        notes: "Private exact text",
      });
      if (!value.item) throw new Error(JSON.stringify(value));
      return value.item.id;
    }
    const ticket = await createTicket(deps, {
      ...source(),
      title: "N's private ticket",
      description: "Private exact text",
    });
    if (!ticket.ticket) throw new Error(JSON.stringify(ticket));
    if (kind === "ticket") return ticket.ticket.id;
    const comment = await commentTicket(deps, {
      ...source(),
      id: ticket.ticket.id,
      body: "N's private comment",
    });
    if (!comment.comment) throw new Error(JSON.stringify(comment));
    return comment.comment.id;
  }
  for (const common of ["primary", "everyone"] as const) {
    it.each(["scratchpad", "ticket", "comment"] as const)(
      `asks before publishing a private %s from ${common}`,
      async (kind) => {
        await worker(async () => {
          const id = await saved(kind);
          const request = {
            name: "koala_make_common",
            args: { kind, id },
          } as unknown as ToolRequest;
          await koalaUsePrepareConsent(current(common), request);
          expect(request.heldForApproval).toBe(true);
          expect(request.koalaUseConsent).toBe("record");
          expect(request.fleetSummary?.lines.join("\n")).toContain("Private exact text");
        });
      },
    );
  }
  it.each(["scratchpad", "ticket", "comment"] as const)(
    "also denies a direct private %s promotion from the principal conversation",
    async (kind) => {
      await worker(async () => {
        const id = await saved(kind);
        const ctx = current("primary");
        const preview = await koalaUseReadPromotion(f.db, ctx.context, kind, id);
        expect(preview?.alreadyCommon).toBe(false);
        await expect(koalaUsePromote(f.db, ctx.context, preview!)).rejects.toThrow("approval");
      });
    },
  );
  it("keeps explicit remember.make_common behind consent in the principal conversation", async () => {
    const request = {
      name: "remember",
      args: { content: "An explicitly promoted private fact", make_common: true },
    } as unknown as ToolRequest;
    await worker(() => koalaUsePrepareConsent(current("primary"), request));
    expect(request.heldForApproval).toBe(true);
    expect(request.koalaUseConsent).toBe("memory");
  });
});
