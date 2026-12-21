import { appendFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createPilotStops } from "./stop-gate.js";

const folder = () => mkdtempSync(path.join(tmpdir(), "pilot-stops-"));

describe("Pilot Stops on the bot computer", () => {
  it("still refuses a stopped run after a restart, however many runs were stopped", async () => {
    const file = path.join(folder(), "stops.log");
    const earlier = Array.from({ length: 5_000 }, (_, index) => [
      "computer",
      `run-${index + 1}`,
      false,
    ]);
    appendFileSync(file, earlier.map((line) => `${JSON.stringify(line)}\n`).join(""));
    const before = createPilotStops(file);
    expect(await before.stop("computer", "run-0")).toMatchObject({ started: false });
    expect(before.admit("computer", "run-0:1")).toBeUndefined();
    expect(before.admit("computer", "run-1:1")).toBeUndefined();

    // A request the server sent before Stop, arriving at the restarted supervisor.
    const after = createPilotStops(file);
    expect(after.admit("computer", "run-0:1")).toBeUndefined();
    expect(after.admit("computer", "run-5000:3")).toBeUndefined();
    expect(after.admit("other-computer", "run-0:1")).toBeDefined();
    expect(after.admit("computer", "new-run:1")).toBeDefined();
  });

  it("refuses every run when it cannot read its Stops, and skips only a cut last line", () => {
    const unreadable = folder();
    mkdirSync(path.join(unreadable, "stops.log"));
    expect(
      createPilotStops(path.join(unreadable, "stops.log")).admit("c", "run:1"),
    ).toBeUndefined();

    const cut = path.join(folder(), "stops.log");
    appendFileSync(cut, `${JSON.stringify(["c", "stopped", false])}\n["c","half`);
    const read = createPilotStops(cut);
    expect(read.admit("c", "stopped:1")).toBeUndefined();
    expect(read.admit("c", "other:1")).toBeDefined();

    const broken = path.join(folder(), "stops.log");
    appendFileSync(broken, `["c","half\n${JSON.stringify(["c", "stopped", false])}\n`);
    expect(createPilotStops(broken).admit("c", "other:1")).toBeUndefined();
  });
});
