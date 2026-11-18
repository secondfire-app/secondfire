import { koalaUseBoardEventVisible, runAsSystem } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { koalaUseConsentedCall, koalaUsePrepareConsent } from "./koala-use-consent.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolCall } from "./runs/tools/run-tool-gate.js";
import type { ToolRequest } from "./runs/tools/run-tool-request.js";
import {
  addScratchpadItemFromTool,
  listScratchpadItemsFromTool,
} from "./tasks/scratchpad-tools.js";
import { commentTicket, createTicket, getTicket } from "./tasks/ticket-tools.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala explicit promotion through the existing approval gate", () => {
  let fixture: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  const worker = <T>(action: () => Promise<T>) =>
    runAsSystem("exercise explicit publication", action);
  const scope = (person: "M" | "N") => ({
    ...fixture.runs[person],
    runId: fixture.runs[person].id,
  });
  const ctx = () =>
    ({
      deps: { prisma: fixture.db },
      run: fixture.runs.M,
      runId: fixture.runs.M.id,
      bot: { id: fixture.id("bot"), name: "Invented agent" },
      thread: { id: fixture.id("private") },
      context: {
        ...scope("M"),
        operationId: "test",
        traceId: "test",
        signal: new AbortController().signal,
      },
    }) as unknown as RunContext;
  const request = (kind: string, id: string) =>
    ({ name: "koala_make_common", args: { kind, id } }) as unknown as ToolRequest;
  const execute = (proposed: ToolRequest, approved: boolean) =>
    worker(async () => {
      const call = {
        name: proposed.name,
        args: proposed.args,
        bypassApproval: !approved,
        claimedEffect: approved,
        applied: { effect: { status: approved ? "approved" : "intended" } },
        finish: async (value: unknown) => value,
      } as unknown as ToolCall;
      return koalaUseConsentedCall(ctx(), proposed, call, async () => ({
        error: "Tool has no publication handler",
      }));
    });
  beforeAll(async () => {
    fixture = await createKoalaUseFixture();
  }, 120_000);
  afterAll(async () => {
    await fixture?.cleanup();
  });

  it("keeps a denied scratchpad private and makes the same item common only after yes", async () => {
    const created = await worker(() =>
      addScratchpadItemFromTool(
        { prisma: fixture.db },
        { ...scope("M"), title: "Private note for publication", notes: "Exact invented note text" },
      ),
    );
    if (!created.item) throw new Error(JSON.stringify(created));
    const proposed = request("scratchpad", created.item.id);
    await worker(() => koalaUsePrepareConsent(ctx(), proposed));
    expect(proposed.koalaUseConsent).toBe("record");
    expect(proposed.fleetSummary?.lines.join("\n")).toContain("Exact invented note text");
    await execute(proposed, false);
    expect(
      await worker(() => listScratchpadItemsFromTool({ prisma: fixture.db }, scope("N"))),
    ).toEqual({ items: [] });
    await execute(proposed, true);
    const visible = await worker(() =>
      listScratchpadItemsFromTool({ prisma: fixture.db }, scope("N")),
    );
    expect(visible.items).toHaveLength(1);
    expect(visible.items[0]?.id).toBe(created.item.id);
  });

  it("asks once for a private ticket plus one comment, leaving other comments private", async () => {
    const deps = { prisma: fixture.db };
    const created = await worker(() =>
      createTicket(deps, {
        ...scope("M"),
        title: "Ticket shown in full",
        description: "Exact ticket text",
      }),
    );
    if (!created.ticket) throw new Error(JSON.stringify(created));
    const ticket = created.ticket;
    const first = await worker(() =>
      commentTicket(deps, { ...scope("M"), id: ticket.id, body: "Publish this comment" }),
    );
    if (!first.comment) throw new Error(JSON.stringify(first));
    await worker(() =>
      commentTicket(deps, {
        ...scope("M"),
        id: ticket.id,
        body: "Keep this other comment private",
      }),
    );
    const proposed = request("comment", first.comment.id);
    await worker(() => koalaUsePrepareConsent(ctx(), proposed));
    expect(proposed.koalaUseConsent).toBe("record");
    expect(proposed.fleetSummary?.lines.join("\n")).toContain("Exact ticket text");
    expect(proposed.fleetSummary?.lines.join("\n")).toContain("Publish this comment");
    expect(proposed.fleetSummary?.lines.join("\n")).not.toContain(
      "Keep this other comment private",
    );
    await execute(proposed, false);
    expect(await worker(() => getTicket(deps, { ...scope("N"), ref: ticket.ref }))).toHaveProperty(
      "error",
    );
    await execute(proposed, true);
    const visible = await worker(() => getTicket(deps, { ...scope("N"), ref: ticket.ref }));
    expect(visible.ticket?.id).toBe(ticket.id);
    expect(visible.comments?.map((row) => row.body)).toEqual(["Publish this comment"]);
    const hidden = await worker(() =>
      commentTicket(deps, {
        ...scope("M"),
        id: ticket.id,
        body: "New private comment on common parent",
      }),
    );
    if (!hidden.comment) throw new Error(JSON.stringify(hidden));
    const event = {
      spaceId: fixture.id("space"),
      ticketId: ticket.id,
      commentId: hidden.comment.id,
      createdAt: new Date().toISOString(),
    };
    expect(await koalaUseBoardEventVisible(fixture.db, scope("M"), event)).toBe(true);
    expect(await koalaUseBoardEventVisible(fixture.db, scope("N"), event)).toBe(false);
    expect(await worker(() => getTicket(deps, { ...scope("N"), ref: ticket.ref }))).toEqual(
      visible,
    );
    await worker(() => fixture.db.thread.delete({ where: { id: fixture.id("private") } }));
    const afterDelete = await worker(() => getTicket(deps, { ...scope("N"), ref: ticket.ref }));
    expect(afterDelete.ticket?.id).toBe(ticket.id);
    expect(afterDelete.comments?.map((row) => row.body)).toEqual(["Publish this comment"]);
  });
});
