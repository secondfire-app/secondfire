import type { ComputerRef, PageBrowserCommand } from "@secondfire/adapter-kit";
import { PILOT_KNOWS } from "@secondfire/contracts";
import { expect, it } from "vitest";
import type { RunContext } from "../../assembly/run-context.js";
import { startPilotBrowser } from "./pilot-browser.js";

it.each([
  ["came on as a Stop ended the run", PILOT_KNOWS, true],
  [
    "a supervisor of before turned on, whose browser may send twice",
    ["sign-ins", "files", "person", "slow", "wrong", "fresh"],
    false,
  ],
])("still turns off a computer that %s", async (_name, knows, stops) => {
  const stop = new AbortController();
  const asked: Array<{ command: string; on: string; live: boolean }> = [];
  const computer = { id: "computer", botId: "bot", kind: "docker", providerRef: "computer" };
  const own = { id: "own", botId: "pilot-0123456789abcdef01234567", boot: "start", knows };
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
    if (writes === 1 || !stops) return 1;
    stop.abort();
    return 0;
  };
  const queued: string[] = [];
  const prisma = {
    $executeRaw,
    // No change of the keys is going on.
    $queryRaw: async () => [{ held: true }],
    $transaction: (act: (tx: unknown) => unknown) => act(prisma),
  };
  const jobs = {
    enqueue: async () => void queued.push("queued"),
    enqueueIn: async () => void queued.push("queued at birth"),
    cancel: async () => void queued.push("cancelled"),
  };
  const ctx = {
    runId: "run",
    run: { spaceId: "space", userId: "person", botId: "bot" },
    deps: { sandbox: { pageBrowser }, prisma, jobs },
    context: { signal: stop.signal, pilotBoot: "start" },
  } as unknown as RunContext;
  expect(await startPilotBrowser(ctx, computer as ComputerRef, "job")).toBe("off");
  expect(asked).toEqual([
    { command: "freefall_computer", on: "computer", live: true },
    { command: "freefall_pilot", on: "own", live: true },
  ]);
  // Were this server to end meanwhile, another one would do it.
  expect(queued).toEqual(["queued at birth", "queued", "cancelled"]);
});
