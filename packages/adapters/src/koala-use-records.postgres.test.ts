import { runAsSystem, runAsTenant } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadAgentScratchpadContext } from "./runtime/context/scratchpad-context.js";
import {
  addScratchpadItemFromTool,
  listScratchpadItemsFromTool,
} from "./tasks/scratchpad-tools.js";
import { loadAgentTicketContext } from "./tasks/ticket-context.js";
import { commentTicket, createTicket, getTicket, listBoardTickets } from "./tasks/ticket-tools.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
const NOTE = "Invented private note eucalyptus-481";
const TICKET = "Invented private ticket eucalyptus-482";
const COMMENT = "Invented private comment eucalyptus-483";

suite("Koala scratchpad and ticket origins with restricted PostgreSQL", () => {
  let fixture: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  let ticketId: string;
  let ticketRef: string;
  let commonRef: string;
  const input = (person: keyof typeof fixture.runs) => ({
    ...fixture.runs[person],
    runId: fixture.runs[person].id,
  });
  const worker = <T>(action: () => Promise<T>) =>
    runAsSystem("exercise worker record isolation", action);
  const deps = () => ({ prisma: fixture.db });

  beforeAll(async () => {
    fixture = await createKoalaUseFixture();
    await worker(() => addScratchpadItemFromTool(deps(), { ...input("M"), title: NOTE }));
    const created = await worker(() => createTicket(deps(), { ...input("M"), title: TICKET }));
    if (!("ticket" in created)) throw new Error(JSON.stringify(created));
    ticketId = created.ticket!.id;
    ticketRef = created.ticket!.ref;
    const comment = await worker(() =>
      commentTicket(deps(), { ...input("M"), id: ticketId, body: COMMENT }),
    );
    expect(comment).toHaveProperty("comment");
    const common = await worker(() =>
      createTicket(deps(), { ...input("automatic"), title: "Existing common ticket" }),
    );
    if (!("ticket" in common)) throw new Error(JSON.stringify(common));
    commonRef = common.ticket!.ref;
    await worker(() =>
      commentTicket(deps(), { ...input("M"), id: common.ticket!.id, body: COMMENT }),
    );
  }, 120_000);
  afterAll(async () => {
    await fixture?.cleanup();
  });

  it.each(["N", "T", "A", "automatic"] as const)(
    "hides the private scratchpad from %s's prompt and tools",
    async (person) => {
      const scope = input(person);
      expect(await worker(() => loadAgentScratchpadContext(deps(), scope))).toBeUndefined();
      expect(await worker(() => listScratchpadItemsFromTool(deps(), scope))).toEqual({ items: [] });
    },
  );

  it.each(["N", "T", "A", "automatic"] as const)(
    "hides the private ticket and comment from %s's prompt and tools",
    async (person) => {
      const scope = input(person);
      expect(
        await worker(() => loadAgentTicketContext(deps(), { ...scope, text: ticketRef })),
      ).toBeUndefined();
      expect(await worker(() => getTicket(deps(), { ...scope, ref: ticketRef }))).toEqual({
        error: `Ticket ${ticketRef} not found.`,
      });
      expect(JSON.stringify(await worker(() => listBoardTickets(deps(), scope)))).not.toContain(
        TICKET,
      );
    },
  );

  it("hides both resource tables and comments in N's direct tenant reads", async () => {
    const scope = input("N");
    const data = await runAsTenant(scope, async () => ({
      notes: await fixture.db.scratchpadItem.findMany(),
      tickets: await fixture.db.ticket.findMany(),
      comments: await fixture.db.ticketComment.findMany(),
    }));
    expect(data.notes).toEqual([]);
    expect(data.comments).toEqual([]);
    expect(JSON.stringify(data.tickets)).not.toContain(TICKET);
  });

  it("hides a private comment even when its parent ticket is common", async () => {
    const found = await worker(() => getTicket(deps(), { ...input("N"), ref: commonRef }));
    expect(found).toHaveProperty("ticket");
    expect(found).toHaveProperty("comments", []);
  });

  it("makes shared origins available immediately and removes them on revocation", async () => {
    await fixture.share("N");
    expect(
      JSON.stringify(await worker(() => listScratchpadItemsFromTool(deps(), input("N")))),
    ).toContain(NOTE);
    expect(
      JSON.stringify(await worker(() => getTicket(deps(), { ...input("N"), ref: ticketRef }))),
    ).toContain(COMMENT);
    await fixture.revoke("N");
    expect(await worker(() => listScratchpadItemsFromTool(deps(), input("N")))).toEqual({
      items: [],
    });
    expect(await worker(() => getTicket(deps(), { ...input("N"), ref: ticketRef }))).toEqual({
      error: `Ticket ${ticketRef} not found.`,
    });
  });

  it("lets M use source records from another own chat", async () => {
    expect(
      JSON.stringify(await worker(() => listScratchpadItemsFromTool(deps(), input("M2")))),
    ).toContain(NOTE);
    expect(
      JSON.stringify(await worker(() => getTicket(deps(), { ...input("M2"), ref: ticketRef }))),
    ).toContain(COMMENT);
  });
});
