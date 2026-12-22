import { appendFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type Docker from "dockerode";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";

await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  process.env.DATA_DIR = mkdtempSync(`${(await import("node:os")).tmpdir()}/supervisor-`);
});
const { controlEachAction, createPilotStops, pilotStopGate, stopPilotRun } = await import(
  "./stop-gate.js"
);

const stopsFile = () => path.join(mkdtempSync(path.join(tmpdir(), "pilot-stops-")), "stops.log");
const line = (...fields: unknown[]) => `${JSON.stringify(fields)}\n`;

afterEach(() => {
  vi.useRealTimers();
});

describe("Pilot Stops on the bot computer", () => {
  it("still refuses a stopped run after a restart, however many runs were stopped", async () => {
    const file = stopsFile();
    const earlier = Array.from({ length: 5_000 }, (_, index) =>
      line("computer", `run-${index + 1}`, false, "boot-0"),
    );
    appendFileSync(file, earlier.join(""));
    const before = createPilotStops(file, "boot-1");
    expect(await before.stop("computer", "run-0")).toMatchObject({ started: false, pending: 0 });
    expect(before.admit("computer", "run-0:1")).toBeUndefined();
    expect(before.admit("computer", "run-1:1")).toBeUndefined();

    // A request the server sent before Stop, arriving at the restarted supervisor.
    const after = createPilotStops(file, "boot-2");
    expect(after.admit("computer", "run-0:1")).toBeUndefined();
    expect(after.admit("computer", "run-5000:3")).toBeUndefined();
    expect(after.admit("other-computer", "run-0:1")).toBeDefined();
    expect(after.admit("computer", "new-run:1")).toBeDefined();
  });

  it("never vouches for what an earlier process or another start ran", async () => {
    const file = stopsFile();
    await createPilotStops(file, "boot-1").stop("computer", "run");
    // Restarted between the two replies: the new process cannot know what still runs.
    const restarted = createPilotStops(file, "boot-2");
    expect(await restarted.stop("computer", "run", 5)).toMatchObject({
      boot: "boot-2",
      pending: 1,
    });
    // Restarted before Stop: a command the earlier process started is still running.
    expect(await restarted.stop("computer", "fresh", 0, async () => 1)).toMatchObject({
      pending: 1,
    });
    expect(
      await restarted.stop("computer", "unseen", 0, async () => Promise.reject(new Error("down"))),
    ).toMatchObject({ pending: 1 });
  });

  it("keeps a command pending until Docker reports it exited", async () => {
    vi.useFakeTimers();
    const stops = createPilotStops(stopsFile(), "boot");
    for (const [run, inspect] of [
      ["alive", async () => ({ Running: true })],
      ["unknown", async () => Promise.reject(new Error("inspect failed"))],
    ] as const) {
      const work = stops.admit("computer", `${run}:1`);
      expect(work?.dispatch()).toBe(true);
      work?.hold()({ inspect } as unknown as Docker.Exec);
      work?.end();
      await vi.advanceTimersByTimeAsync(61_000);
      expect(await stops.stop("computer", run)).toMatchObject({ pending: 1 });
    }
  });

  it("blocks and interrupts first, and refuses everything when the Stop cannot be written", async () => {
    const file = stopsFile();
    const stops = createPilotStops(file, "boot");
    const work = stops.admit("computer", "run:1");
    const interrupt = vi.fn();
    work?.onStop(interrupt);
    // The file's place is taken, so the write fails.
    mkdirSync(file);
    await expect(stops.stop("computer", "run")).rejects.toThrow();
    expect(interrupt).toHaveBeenCalled();
    expect(work?.dispatch()).toBe(false);
    expect(stops.admit("computer", "other:1")).toBeUndefined();
    await expect(stops.stop("computer", "run")).rejects.toThrow();
  });

  it("refuses every run when its Stops are unreadable, cut or malformed", () => {
    const unreadable = stopsFile();
    mkdirSync(unreadable);
    const valid = line("c", "stopped", false, "boot");
    for (const text of [
      `${valid}["c","half`,
      `${valid}["c","half\n${valid}`,
      `${valid}${line("c", "run", false)}`,
      `${valid}${line("c", "", false, "boot")}`,
      `${valid}${line("c", "run", "no", "boot")}`,
      `${valid}${line({ computer: "c" })}`,
    ]) {
      const file = stopsFile();
      appendFileSync(file, text);
      expect([text, createPilotStops(file).admit("c", "other:1")]).toEqual([text, undefined]);
    }
    expect(createPilotStops(unreadable).admit("c", "run:1")).toBeUndefined();

    const intact = stopsFile();
    appendFileSync(intact, valid);
    expect(createPilotStops(intact).admit("c", "stopped:1")).toBeUndefined();
    expect(createPilotStops(intact).admit("c", "other:1")).toBeDefined();
  });

  it("sends control actions one at a time and keeps a lost reply pending", async () => {
    const sent: string[][] = [];
    const app = new Hono();
    app.use("/computers/:id/*", pilotStopGate);
    app.post("/computers/:id/actions", async (c) => {
      const { stopAfter, lose } = await c.req.json();
      const result = await controlEachAction(["first", "second"], async (batch) => {
        sent.push(batch);
        if (stopAfter) await stopPilotRun("computer", "pair-run");
        if (lose) throw new Error("socket hang up");
        return { completed: batch.length };
      });
      return c.json(result);
    });
    const act = (lease: string, body: object) =>
      app.request("/computers/computer/actions", {
        method: "POST",
        headers: { "content-type": "application/json", "x-rakazo-screen-lease-id": lease },
        body: JSON.stringify(body),
      });

    // Stop while the first action runs: the second never leaves.
    expect((await act("pair-run:1", { stopAfter: true })).status).toBe(409);
    expect(sent).toEqual([["first"]]);

    // The reply never came, so nothing proves the service finished.
    await act("lost-run:1", { lose: true });
    expect(await stopPilotRun("computer", "lost-run", 50)).toMatchObject({ pending: 1 });
  });
});
