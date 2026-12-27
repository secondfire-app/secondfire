import type { ComputerRef, PageBrowserCommand } from "@rakazo/adapter-kit";
import { expect, it } from "vitest";
import type { RunContext } from "../../assembly/run-context.js";
import { startPilotBrowser } from "./pilot-browser.js";

it("still turns off a computer that came on as a Stop ended the run", async () => {
  const stop = new AbortController();
  const asked: Array<{ command: string; on: string; live: boolean }> = [];
  const computer = { id: "computer", botId: "bot", kind: "docker", providerRef: "computer" };
  const own = { id: "own", botId: "pilot-0123456789abcdef01234567", boot: "start" };
  const pageBrowser = async (
    at: ComputerRef,
    { command }: PageBrowserCommand,
    { signal }: RunContext["context"],
  ) => {
    asked.push({ command, on: at.id, live: !signal.aborted });
    return command === "freefall_computer"
      ? { ok: true, computer: own }
      : { ok: true, ended: { sure: true } };
  };
  // The job is still there when its computer is asked for, and gone when that computer is on.
  let writes = 0;
  const $executeRaw = async () => {
    writes += 1;
    if (writes === 1) return 1;
    stop.abort();
    return 0;
  };
  const ctx = {
    runId: "run",
    run: { userId: "person" },
    deps: { sandbox: { pageBrowser }, prisma: { $executeRaw } },
    context: { signal: stop.signal },
  } as unknown as RunContext;
  expect(await startPilotBrowser(ctx, computer as ComputerRef, "job")).toBe("off");
  expect(asked).toEqual([
    { command: "freefall_computer", on: "computer", live: true },
    { command: "freefall_pilot", on: "own", live: true },
  ]);
});
