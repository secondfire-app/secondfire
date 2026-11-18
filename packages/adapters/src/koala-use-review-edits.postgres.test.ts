import { runAsSystem } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { koalaUsePrepareConsent } from "./koala-use-consent.js";
import type { RunContext } from "./runs/assembly/run-context.js";
import type { ToolRequest } from "./runs/tools/run-tool-request.js";
import {
  addScratchpadItemFromTool,
  completeScratchpadItemFromTool,
} from "./tasks/scratchpad-tools.js";
import { createTicket, updateTicket } from "./tasks/ticket-tools.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala review: metadata changes and private assignment", () => {
  let f: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  const worker = <T>(action: () => Promise<T>) => runAsSystem("review metadata edits", action);
  const scope = (person: "M" | "automatic" = "M") => ({
    ...f.runs[person],
    runId: f.runs[person].id,
  });
  const ctx = () =>
    ({
      deps: { prisma: f.db },
      run: f.runs.M,
      runId: f.runs.M.id,
      bot: { id: f.id("bot"), name: "Invented agent" },
      context: scope(),
    }) as unknown as RunContext;
  beforeAll(async () => {
    f = await createKoalaUseFixture();
    await f.owner.query(
      'INSERT INTO bots (id,"spaceId","userId",name,color,"updatedAt") VALUES ($1,$2,$3,\'Other invented agent\',\'blue\',now())',
      [f.id("other-bot"), f.id("space"), f.id("M")],
    );
    await f.owner.query(
      'INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,"userId",level) VALUES ($1,$2,$3,\'user\',$4,\'full\')',
      [f.id("other-bot-grant"), f.id("space"), f.id("other-bot"), f.id("M")],
    );
  }, 120_000);
  afterAll(async () => {
    await f?.cleanup();
  });
  it.each(["ticket", "scratchpad"] as const)(
    "allows common %s status changes without consent or text",
    async (kind) =>
      worker(async () => {
        const id =
          kind === "ticket"
            ? (
                await createTicket(
                  { prisma: f.db },
                  { ...scope("automatic"), title: "Common ticket" },
                )
              ).ticket!.id
            : (
                await addScratchpadItemFromTool(
                  { prisma: f.db },
                  { ...scope("automatic"), title: "Common note" },
                )
              ).item!.id;
        const request = {
          name: kind === "ticket" ? "ticket_update" : "scratchpad_complete",
          args: kind === "ticket" ? { id, status: "closed" } : { itemId: id },
        } as unknown as ToolRequest;
        await koalaUsePrepareConsent(ctx(), request);
        expect(request.koalaUseConsent).toBeUndefined();
        const result =
          kind === "ticket"
            ? await updateTicket({ prisma: f.db }, { ...scope(), id, status: "closed" })
            : await completeScratchpadItemFromTool({ prisma: f.db }, { ...scope(), itemId: id });
        expect(result).not.toHaveProperty("error");
      }),
  );
  it("allows common reassignment without text but still asks for new text", async () =>
    worker(async () => {
      const ticket = (
        await createTicket({ prisma: f.db }, { ...scope("automatic"), title: "Common assignment" })
      ).ticket!;
      await expect(
        updateTicket(
          { prisma: f.db },
          { ...scope(), id: ticket.id, ownerBotId: f.id("other-bot") },
        ),
      ).resolves.toHaveProperty("ticket.assigneeBotId", f.id("other-bot"));
      const request = {
        name: "ticket_update",
        args: { id: ticket.id, description: "Private new text" },
      } as unknown as ToolRequest;
      await koalaUsePrepareConsent(ctx(), request);
      expect(request.koalaUseConsent).toBe("edit");
    }));
  it.each(["create", "update"] as const)(
    "refuses private other-agent %s before any wake",
    async (operation) =>
      worker(async () => {
        const wake = vi.fn();
        const deps = { prisma: f.db, onTicketChange: wake };
        const result =
          operation === "create"
            ? await createTicket(deps, {
                ...scope(),
                title: "Private assignment",
                ownerBotId: f.id("other-bot"),
              })
            : await updateTicket(deps, {
                ...scope(),
                id: (
                  await createTicket({ prisma: f.db }, { ...scope(), title: "Private assignment" })
                ).ticket!.id,
                ownerBotId: f.id("other-bot"),
              });
        expect(result).toEqual({
          error:
            "A private ticket cannot be assigned to another agent. Make it common with approval first.",
        });
        expect(wake).not.toHaveBeenCalled();
      }),
  );
});
