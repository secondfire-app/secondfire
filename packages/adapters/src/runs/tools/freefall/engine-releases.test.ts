import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Followed } from "./engine-releases.js";
import { activeEngine, readEngineState, rollbackEngine, updateEngine } from "./engine-releases.js";

const revision = "a".repeat(40);
const followed = (version: string, digest = "b") =>
  `v${version} ${revision} ${digest.repeat(64)}\n`;

describe("the nightly Freefall update", () => {
  let root: string;
  let worker: string;
  let open: number;
  let fails: boolean;

  const image = (version: string) => writeFileSync(join(worker, "VERSION"), version);
  const prepare = async ({ version, digest }: Followed) => {
    if (fails) throw new Error("trial failed");
    const name = `${version}-${digest.slice(0, 12)}`;
    mkdirSync(join(root, "releases", name), { recursive: true });
    return name;
  };
  const whileIdle = async (change: () => void) => {
    if (!open) change();
    return open;
  };
  const nightly = (record: string) => updateEngine({ root, worker, record, prepare, whileIdle });
  const started = () => activeEngine(worker, root)?.split("releases/")[1] ?? "image";

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "freefall-engines-"));
    worker = mkdtempSync(join(tmpdir(), "freefall-image-"));
    image("0.3.2");
    open = 0;
    fails = false;
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
    rmSync(worker, { recursive: true, force: true });
  });

  it("switches after the trial, goes back, and holds the release it left", async () => {
    expect(await nightly("v0.3.2")).toBe("current");
    expect(started()).toBe("image");
    expect(await nightly(followed("0.3.10"))).toBe("activated");
    expect(started()).toBe(`0.3.10-${"b".repeat(12)}`);
    const record = followed("0.3.10");
    expect(await rollbackEngine({ root, record, whileIdle })).toBe("rolled_back");
    expect(started()).toBe("image");
    expect(await nightly(record)).toBe("held");
    expect(await nightly(followed("0.4.0", "c"))).toBe("activated");
    expect(started()).toBe(`0.4.0-${"c".repeat(12)}`);
  });

  it("keeps the release it has when the trial fails or nothing was reviewed", async () => {
    await nightly(followed("0.3.3"));
    fails = true;
    await expect(nightly(followed("0.3.4", "c"))).rejects.toThrow("trial failed");
    await expect(nightly("v0.3.4")).rejects.toThrow("No revision and SHA-256");
    await expect(nightly("latest")).rejects.toThrow("not written as expected");
    expect(started()).toBe(`0.3.3-${"b".repeat(12)}`);
  });

  it("changes nothing while a job is open, neither forward nor back", async () => {
    await nightly(followed("0.3.3"));
    open = 1;
    expect(await nightly(followed("0.3.4", "c"))).toBe("waiting");
    expect(await rollbackEngine({ root, record: "", whileIdle })).toBe("waiting");
    expect(started()).toBe(`0.3.3-${"b".repeat(12)}`);
  });

  it("keeps only the release in use and the one before", async () => {
    for (const [version, digest] of [
      ["0.3.3", "b"],
      ["0.3.4", "c"],
      ["0.3.5", "d"],
    ] as const)
      await nightly(followed(version, digest));
    expect(existsSync(join(root, "releases", `0.3.3-${"b".repeat(12)}`))).toBe(false);
    expect(readEngineState(root)).toMatchObject({
      current: `0.3.5-${"d".repeat(12)}`,
      previous: `0.3.4-${"c".repeat(12)}`,
    });
  });

  it("starts the image's release once an upgrade of Secondfire is as new, or with no folder", async () => {
    await nightly(followed("0.3.3"));
    expect(activeEngine(worker, "")).toBeUndefined();
    image("0.3.3");
    expect(started()).toBe("image");
    image("0.3.4");
    expect(await nightly(followed("0.3.3"))).toBe("image_newer");
  });
});
