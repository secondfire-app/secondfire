import { runAsSystem } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addScratchpadItemFromTool,
  listScratchpadItemsFromTool,
  updateScratchpadItemFromTool,
} from "./tasks/scratchpad-tools.js";
import { createTicket, getTicket, updateTicket } from "./tasks/ticket-tools.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala edits must not inherit a wider audience from an older record", () => {
  let fixture: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  const worker = <T>(action: () => Promise<T>) =>
    runAsSystem("exercise cross-chat edit isolation", action);
  const scope = (person: keyof typeof fixture.runs) => ({
    ...fixture.runs[person],
    runId: fixture.runs[person].id,
  });
  const deps = () => ({ prisma: fixture.db });
  beforeAll(async () => {
    fixture = await createKoalaUseFixture();
    await fixture.share("N");
  }, 120_000);
  afterAll(async () => {
    await fixture?.cleanup();
  });
  it.each(["M", "automatic"] as const)(
    "a scratchpad born under %s does not reveal M2's new private text to N",
    async (source) => {
      const created = await worker(() =>
        addScratchpadItemFromTool(deps(), { ...scope(source), title: `Original note ${source}` }),
      );
      if (!created.item) throw new Error(JSON.stringify(created));
      const secret = `Private second-chat note ${source} eucalyptus-501`;
      await worker(() =>
        updateScratchpadItemFromTool(deps(), {
          ...scope("M2"),
          itemId: created.item!.id,
          notes: secret,
        }),
      ).catch(() => undefined);
      expect(
        JSON.stringify(await worker(() => listScratchpadItemsFromTool(deps(), scope("N")))),
      ).not.toContain(secret);
    },
  );
  it.each(["M", "automatic"] as const)(
    "a ticket born under %s does not reveal M2's new private text to N",
    async (source) => {
      const created = await worker(() =>
        createTicket(deps(), { ...scope(source), title: `Original ticket ${source}` }),
      );
      if (!created.ticket) throw new Error(JSON.stringify(created));
      const secret = `Private second-chat ticket ${source} eucalyptus-502`;
      await worker(() =>
        updateTicket(deps(), { ...scope("M2"), id: created.ticket!.id, description: secret }),
      ).catch(() => undefined);
      expect(
        JSON.stringify(
          await worker(() => getTicket(deps(), { ...scope("N"), ref: created.ticket!.ref })),
        ),
      ).not.toContain(secret);
    },
  );
});
