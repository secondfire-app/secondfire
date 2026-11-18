import type { ComputerRef } from "@rakazo/adapter-kit";
import { runAsSystem } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { koalaUseBrowserList } from "./koala-use-file-browser.js";
import { koalaUseListFiles } from "./koala-use-files.js";
import { FakeSandboxProvider } from "./providers/computer/fake/fake-sandbox.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala review: listing work is bounded per request", () => {
  let f: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  beforeAll(async () => {
    f = await createKoalaUseFixture();
  }, 120_000);
  afterAll(async () => {
    await f?.cleanup();
  });
  it.each(["tools", "browser"] as const)("%s batches 300 entries", async (surface) => {
    const measure = async (count: number) => {
      let queries = 0;
      const prisma = new Proxy(f.db, {
        get(target, key) {
          if (key === "$queryRaw")
            return (...args: unknown[]) => {
              queries++;
              return Reflect.apply(target.$queryRaw, target, args);
            };
          return Reflect.get(target, key);
        },
      });
      const sandbox = new FakeSandboxProvider();
      const resolve = vi.spyOn(sandbox, "koalaResolveWorkspacePaths");
      vi.spyOn(sandbox, "listFiles").mockResolvedValue(
        Array.from({ length: count }, (_, i) => ({
          path: `report-${i}.txt`,
          kind: "file",
          size: 1,
        })),
      );
      const run = surface === "tools" ? f.runs.automatic : f.runs.M;
      const context = {
        ...run,
        runId: surface === "tools" ? run.id : undefined,
        operationId: "review",
        traceId: "review",
        signal: AbortSignal.timeout(30_000),
      };
      const computer = { id: "invented", providerRef: "invented", kind: "fake" } as ComputerRef;
      const input = {
        prisma,
        sandbox,
        home: {},
        storedComputerId: run.botId,
        computerMode: "dedicated" as const,
        computer,
        context,
        botId: run.botId,
        running: true,
        homeKey: "invented",
      };
      const entries = await runAsSystem("measure listing complexity", () =>
        surface === "tools"
          ? koalaUseListFiles(sandbox, { ...input, computer: async () => computer }, "")
          : koalaUseBrowserList(input as never, ""),
      );
      expect(entries.filter((entry) => entry.kind === "file")).toHaveLength(count);
      return { queries, resolutions: resolve.mock.calls.length };
    };
    const one = await measure(1);
    const many = await measure(300);
    expect(many.queries).toBeLessThanOrEqual(one.queries + 1);
    expect(many.resolutions).toBeLessThanOrEqual(2);
  });
});
