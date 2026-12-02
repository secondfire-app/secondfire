import { runAsSystem } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { koalaUseConsentedCall, koalaUsePrepareConsent } from "./koala-use-consent.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolCall } from "./runs/tools/run-tool-gate.js";
import type { ToolRequest } from "./runs/tools/run-tool-request.js";
import { taskTools } from "./runs/tools/run-tools-tasks.js";
import {
  addScratchpadItemFromTool,
  listScratchpadItemsFromTool,
} from "./tasks/scratchpad-tools.js";
import { createTicket, getTicket } from "./tasks/ticket-tools.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala cross-chat edit consent with restricted PostgreSQL", () => {
  let fixture: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  const worker = <T>(action: () => Promise<T>) =>
    runAsSystem("exercise cross-chat edit consent", action);
  const scope = (person: keyof typeof fixture.runs) => ({
    ...fixture.runs[person],
    runId: fixture.runs[person].id,
  });
  const ctx = (person: keyof typeof fixture.runs = "M2") => {
    const run = fixture.runs[person];
    return {
      deps: { prisma: fixture.db },
      run,
      runId: run.id,
      bot: { id: run.botId, name: "Invented agent" },
      thread: { id: run.threadId },
      context: {
        ...scope(person),
        operationId: run.id,
        traceId: run.id,
        signal: new AbortController().signal,
      },
    } as unknown as RunContext;
  };
  const make = async (title: string, person: keyof typeof fixture.runs = "M") => {
    const result = await worker(() =>
      addScratchpadItemFromTool({ prisma: fixture.db }, { ...scope(person), title }),
    );
    if (!result.item) throw new Error(JSON.stringify(result));
    return result.item;
  };
  const request = (name: string, args: Record<string, unknown>) =>
    ({ name, args }) as unknown as ToolRequest;
  const execute = (context: RunContext, proposed: ToolRequest, approved: boolean) =>
    worker(async () => {
      const call = {
        name: proposed.name,
        args: proposed.args,
        bypassApproval: !approved,
        claimedEffect: approved,
        applied: { effect: { status: approved ? "approved" : "intended" } },
        finish: async (value: unknown) => value,
      } as unknown as ToolCall;
      return koalaUseConsentedCall(context, proposed, call, () =>
        taskTools[proposed.name]!(context, call),
      );
    });
  beforeAll(async () => {
    fixture = await createKoalaUseFixture();
    await fixture.share("N");
  }, 120_000);
  afterAll(async () => {
    await fixture?.cleanup();
  });

  it("keeps one item with its original chat after yes, and makes no automatic copy", async () => {
    const item = await make("One original item");
    const proposed = request("scratchpad_update", { itemId: item.id, notes: "Approved new text" });
    await worker(() => koalaUsePrepareConsent(ctx(), proposed));
    expect(proposed.koalaUseConsent).toBe("edit");
    expect(proposed.fleetSummary?.lines[0]).toBe(
      "People who read the chat Chat private will see it.",
    );
    await execute(ctx(), proposed, true);
    const found = await worker(() =>
      listScratchpadItemsFromTool({ prisma: fixture.db }, scope("N")),
    );
    expect(found.items.find((row) => row.id === item.id)?.notes).toBe("Approved new text");
    const origin = await fixture.owner.query(
      'SELECT "sourceThreadId" FROM koala_use_origins WHERE kind=\'scratchpad\' AND "itemId"=$1',
      [item.id],
    );
    expect(origin.rows[0].sourceThreadId).toBe(fixture.id("private"));
    expect(found.items.filter((row) => row.title === item.title)).toHaveLength(1);
  });

  it("updates the same ticket only after the approved audience disclosure", async () => {
    const created = await worker(() =>
      createTicket({ prisma: fixture.db }, { ...scope("M"), title: "Original shared ticket" }),
    );
    if (!created.ticket) throw new Error(JSON.stringify(created));
    const original = created.ticket;
    const proposed = request("ticket_update", {
      id: original.id,
      description: "Consented ticket text",
    });
    await worker(() => koalaUsePrepareConsent(ctx(), proposed));
    expect(proposed.koalaUseConsent).toBe("edit");
    await execute(ctx(), proposed, false);
    expect(
      JSON.stringify(
        await worker(() => getTicket({ prisma: fixture.db }, { ...scope("N"), ref: original.ref })),
      ),
    ).not.toContain("Consented ticket text");
    await execute(ctx(), proposed, true);
    const found = await worker(() =>
      getTicket({ prisma: fixture.db }, { ...scope("N"), ref: original.ref }),
    );
    expect(found.ticket?.description).toBe("Consented ticket text");
    expect(found.ticket?.id).toBe(original.id);
  });

  it("does not change or copy the original without yes", async () => {
    const item = await make("Rejected edit original");
    const proposed = request("scratchpad_update", {
      itemId: item.id,
      notes: "Rejected private text",
    });
    await worker(() => koalaUsePrepareConsent(ctx(), proposed));
    expect(await execute(ctx(), proposed, false)).toEqual({
      error: "This change needs the person's approval. Nothing changed.",
    });
    const found = await worker(() =>
      listScratchpadItemsFromTool({ prisma: fixture.db }, scope("M")),
    );
    const copies = found.items.filter((row) => row.title === item.title);
    expect(copies).toHaveLength(1);
    expect(copies[0]).toMatchObject({ id: item.id, notes: "" });
  });

  it("requires yes before deleting an item read outside the current chat", async () => {
    const item = await make("Delete only after consent");
    const proposed = request("scratchpad_remove", { itemId: item.id });
    await worker(() => koalaUsePrepareConsent(ctx(), proposed));
    expect(proposed.koalaUseConsent).toBe("edit");
    expect(proposed.fleetSummary?.lines).toContain("This item will be deleted.");
    await execute(ctx(), proposed, false);
    expect(await worker(() => fixture.db.scratchpadItem.count({ where: { id: item.id } }))).toBe(1);
    await execute(ctx(), proposed, true);
    expect(await worker(() => fixture.db.scratchpadItem.count({ where: { id: item.id } }))).toBe(0);
  });

  it("does not ask when editing from the original chat", async () => {
    const item = await make("Same chat item");
    const proposed = request("scratchpad_update", { itemId: item.id, notes: "Same audience" });
    await worker(() => koalaUsePrepareConsent(ctx("M"), proposed));
    expect(proposed.koalaUseConsent).toBeUndefined();
    expect(await execute(ctx("M"), proposed, false)).toHaveProperty("item.notes", "Same audience");
  });

  it("protects a narrower source when the current chat gains a reader and permits the edit in the source", async () => {
    await fixture.revoke("N");
    await fixture.owner.query(
      'INSERT INTO koala_chats_shares (id,"spaceId","threadId",recipient,"userId") VALUES ($1,$2,$3,\'user\',$4)',
      [fixture.id("share-current-N"), fixture.id("space"), fixture.id("other-m"), fixture.id("N")],
    );
    try {
      const item = await make("Narrower source");
      const proposed = request("scratchpad_update", { itemId: item.id, notes: "No wider readers" });
      await worker(() => koalaUsePrepareConsent(ctx(), proposed));
      expect(proposed.koalaUseConsent).toBeUndefined();
      const blocked = await execute(ctx(), proposed, false);
      expect(blocked).toMatchObject({ error: expect.any(String) });
      expect(JSON.stringify(blocked)).not.toContain("Narrower source");
      expect(proposed.fleetSummary).toBeUndefined();
      const original = request("scratchpad_update", { itemId: item.id, notes: "No wider readers" });
      await worker(() => koalaUsePrepareConsent(ctx("M"), original));
      expect(original.koalaUseConsent).toBeUndefined();
      expect(await execute(ctx("M"), original, false)).toHaveProperty(
        "item.notes",
        "No wider readers",
      );
    } finally {
      await fixture.owner.query("DELETE FROM koala_chats_shares WHERE id=$1", [
        fixture.id("share-current-N"),
      ]);
      await fixture.share("N");
    }
  });

  it("returns not found without another question when M loses the source chat", async () => {
    const item = await make("N-owned source", "N");
    await fixture.owner.query(
      'INSERT INTO koala_chats_shares (id,"spaceId","threadId",recipient,"userId") VALUES ($1,$2,$3,\'user\',$4)',
      [fixture.id("share-source-M"), fixture.id("space"), fixture.id("other-n"), fixture.id("M")],
    );
    const proposed = request("scratchpad_update", { itemId: item.id, notes: "Must not be saved" });
    await worker(() => koalaUsePrepareConsent(ctx(), proposed));
    expect(proposed.koalaUseConsent).toBe("edit");
    await fixture.owner.query("DELETE FROM koala_chats_shares WHERE id=$1", [
      fixture.id("share-source-M"),
    ]);
    const next = request("scratchpad_update", { itemId: item.id, notes: "Must not be saved" });
    expect(await worker(() => koalaUsePrepareConsent(ctx(), next))).toEqual({
      error: "Scratchpad item not found.",
    });
    expect(next.koalaUseConsent).toBeUndefined();
    expect(await execute(ctx(), proposed, true)).toEqual({ error: "Scratchpad item not found." });
  });
  it("checks a common ticket's new readers when changing its assigned agent", async () => {
    await fixture.owner.query(
      'INSERT INTO bots (id,"spaceId","userId",name,color,"updatedAt") VALUES ($1,$2,$3,\'Invented restricted agent\',\'blue\',now())',
      [fixture.id("restricted-bot"), fixture.id("space"), fixture.id("M")],
    );
    await fixture.owner.query(
      "INSERT INTO koala_access_grants (id,\"spaceId\",\"botId\",recipient,\"userId\",level) VALUES ($1,$2,$3,'user',$4,'full'),($5,$2,$3,'user',$6,'hidden')",
      [
        fixture.id("restricted-grant-M"),
        fixture.id("space"),
        fixture.id("restricted-bot"),
        fixture.id("M"),
        fixture.id("restricted-grant-N"),
        fixture.id("N"),
      ],
    );
    for (const person of ["T", "A"])
      await fixture.owner.query(
        'INSERT INTO koala_chats_shares (id,"spaceId","threadId",recipient,"userId") VALUES ($1,$2,$3,\'user\',$4)',
        [
          fixture.id(`current-${person}`),
          fixture.id("space"),
          fixture.id("other-m"),
          fixture.id(person),
        ],
      );
    const created = await worker(() =>
      createTicket(
        { prisma: fixture.db },
        {
          ...scope("automatic"),
          title: "Legacy common ticket before assignment",
          ownerBotId: fixture.id("restricted-bot"),
        },
      ),
    );
    if (!created.ticket) throw new Error(JSON.stringify(created));
    await worker(() =>
      fixture.db.ticket.update({
        where: { id: created.ticket!.id },
        data: { createdByBotId: null },
      }),
    );
    const proposed = request("ticket_update", {
      id: created.ticket.id,
      ownerBotId: fixture.id("bot"),
      description: "Private reassignment text",
    });
    await worker(() => koalaUsePrepareConsent(ctx(), proposed));
    expect(proposed.koalaUseConsent).toBe("edit");
    await execute(ctx(), proposed, false);
    const unchanged = await worker(() =>
      fixture.db.ticket.findUniqueOrThrow({ where: { id: created.ticket!.id } }),
    );
    expect(unchanged.assigneeBotId).toBe(fixture.id("restricted-bot"));
    expect(unchanged.description).not.toBe("Private reassignment text");
    await execute(ctx(), proposed, true);
    expect(
      (
        await worker(() =>
          getTicket({ prisma: fixture.db }, { ...scope("N"), ref: created.ticket!.ref }),
        )
      ).ticket?.description,
    ).toBe("Private reassignment text");
  });
});
