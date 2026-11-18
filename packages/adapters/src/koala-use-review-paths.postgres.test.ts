import type { ComputerRef } from "@rakazo/adapter-kit";
import { runAsSystem } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  normalizeWorkspacePath,
  resolveBotWorkspacePath,
} from "./computers/screens/computer-support.js";
import { koalaUseFilePath } from "./koala-use-files.js";
import { FakeSandboxProvider } from "./providers/computer/fake/fake-sandbox.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala review: original common workspace path aliases", () => {
  let f: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  const sandbox = new FakeSandboxProvider();
  beforeAll(async () => {
    f = await createKoalaUseFixture();
  }, 120_000);
  afterAll(async () => {
    await f?.cleanup();
  });
  for (const computerMode of ["dedicated", "team"] as const) {
    it.each([
      "/",
      "/home/rakazo/report.md",
      "~/notes/x.md",
      String.raw`~\notes\x.md`,
      String.raw`\home\rakazo\notes\x.md`,
      "shared/brief.md",
      "notes/report.md",
    ])(`${computerMode}: resolves %s as before`, async (requested) =>
      runAsSystem("original common file aliases", async () => {
        const run = f.runs.automatic;
        const target = await koalaUseFilePath(
          sandbox,
          {
            prisma: f.db,
            botId: run.botId,
            computerMode,
            computer: async () =>
              ({ id: "invented", providerRef: "invented", kind: "fake" }) as ComputerRef,
            context: {
              ...run,
              runId: run.id,
              operationId: "review",
              traceId: "review",
              signal: AbortSignal.timeout(20_000),
            },
          },
          requested,
        );
        expect(target.stored).toBe(
          normalizeWorkspacePath(resolveBotWorkspacePath(computerMode, run.botId, requested)),
        );
      }),
    );
  }
});
