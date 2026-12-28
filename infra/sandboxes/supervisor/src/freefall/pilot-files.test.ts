import { execFile } from "node:child_process";
import {
  link,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PILOT_FILE_MAX, PILOT_FILES_MAX, pollUntil } from "@secondfire/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const host = vi.hoisted(() => ({
  /** The folder that stands for the disk of each computer. */
  root: "",
  /** The start of the bot's computer that runs now. */
  boot: "start-1",
  /** The copy to the bot's computer dies half way. */
  dies: false,
}));
vi.mock("dockerode", () => ({
  default: class {
    getContainer = (id: string) => ({
      id,
      inspect: async () => ({
        State: { Running: true, StartedAt: id === "bot" ? host.boot : "pilot-start" },
        Config: { Labels: id === "pilot" ? { "secondfire.pilot": "bot start-1" } : {} },
      }),
    });
  },
}));
// The helpers are the real ones. They run here, each on the folder of its own computer.
vi.mock("../exec.js", () => ({
  runContainerCommand: async () => ({ code: 1, stdout: "", stderr: "" }),
  runFileHelper: (
    { id }: { id: string },
    script: string,
    args: string[],
    _signal: AbortSignal,
    { fileInput }: { fileInput?: Buffer },
  ) =>
    new Promise((resolve) => {
      const disk = join(host.root, id);
      const given = args.map((arg) => (arg.startsWith("/home/") ? join(disk, "Downloads") : arg));
      const child = execFile(
        "python3",
        ["-I", "-c", script, ...given],
        { env: { PATH: process.env.PATH, HOME: disk }, maxBuffer: 3 * PILOT_FILE_MAX },
        (error, stdout, stderr) => resolve({ code: error ? 1 : 0, stdout, stderr }),
      );
      if (!fileInput || !host.dies) return child.stdin?.end(fileInput);
      // It is killed while it reads.
      child.stdin?.on("error", () => undefined);
      child.stdin?.write(fileInput.subarray(0, 1 << 20));
      const arrived = async () =>
        (await readdir(join(disk, "Downloads", "Pilot")).catch(() => [])).length > 0;
      const kill = () => child.kill("SIGKILL");
      void pollUntil(arrived, { intervalMs: 20, timeoutMs: 5_000, onTimeout: kill }).then(kill);
    }),
}));

const { passPilotFiles } = await import("./pilot-files.js");

const at = (computer: "pilot" | "bot", ...names: string[]) =>
  join(host.root, computer, "Downloads", ...names);
beforeEach(async () => {
  host.root = await mkdtemp(join(tmpdir(), "pilot-files-"));
  Object.assign(host, { boot: "start-1", dies: false });
  await mkdir(at("pilot"), { recursive: true });
  await mkdir(at("bot"), { recursive: true });
});
afterEach(() => rm(host.root, { recursive: true, force: true }));

it("passes a file as it is, beside one of the same name", async () => {
  const content = Buffer.from([0, 255, 10, 13, 128]);
  await writeFile(at("pilot", "fattura.pdf"), content);
  await mkdir(at("bot", "Pilot"));
  await writeFile(at("bot", "Pilot", "fattura.pdf"), "di prima");
  expect(await passPilotFiles("pilot", [{ name: "fattura.pdf" }])).toEqual([
    { name: "fattura (1).pdf" },
  ]);
  expect(await readFile(at("bot", "Pilot", "fattura (1).pdf"))).toEqual(content);
  expect(await readFile(at("bot", "Pilot", "fattura.pdf"), "utf8")).toBe("di prima");
});

it("gives a file its name only once all of it is there", async () => {
  await writeFile(at("pilot", "archivio.zip"), Buffer.alloc(3 << 20, 1));
  host.dies = true;
  expect(await passPilotFiles("pilot", [{ name: "archivio.zip" }])).toEqual([
    { name: "archivio.zip", why: "failed" },
  ]);
  const [part, ...others] = await readdir(at("bot", "Pilot"));
  expect([part, others]).toEqual([expect.stringMatching(/^\.arriving-/), []]);
  // What a copy that died left goes with a later one.
  await utimes(at("bot", "Pilot", part!), 1, 1);
  host.dies = false;
  expect(await passPilotFiles("pilot", [{ name: "archivio.zip" }])).toEqual([
    { name: "archivio.zip" },
  ]);
  expect(await readdir(at("bot", "Pilot"))).toEqual(["archivio.zip"]);
});

it("passes ten files, whatever the computer of the job names", async () => {
  const names = Array.from({ length: PILOT_FILES_MAX + 2 }, (_, index) => `${index}.txt`);
  for (const name of names) await writeFile(at("pilot", name), "x");
  const passed = await passPilotFiles(
    "pilot",
    names.map((name) => ({ name })),
  );
  expect(passed.slice(PILOT_FILES_MAX).map(({ why }) => why)).toEqual(["many", "many"]);
  expect(await readdir(at("bot", "Pilot"))).toHaveLength(PILOT_FILES_MAX);
});

it("passes no link, no name that leaves the folder, and nothing over the limit", async () => {
  const outside = join(host.root, "pilot", "cookies");
  await writeFile(outside, "of the browser");
  await symlink(outside, at("pilot", "link.txt"));
  const twice = join(host.root, "pilot", "history");
  await writeFile(twice, "of the browser");
  await link(twice, at("pilot", "same.txt"));
  await mkdir(at("pilot", "folder"));
  await writeFile(at("pilot", ".hidden"), "x");
  await writeFile(at("pilot", "large.bin"), Buffer.alloc(PILOT_FILE_MAX + 1));
  const names = ["link.txt", "same.txt", "folder", "../cookies", outside, ".hidden", "large.bin"];
  expect(
    await passPilotFiles(
      "pilot",
      names.map((name) => ({ name })),
    ),
  ).toEqual(names.map((name) => ({ name, why: "failed" })));
  expect(await readdir(at("bot"))).toEqual([]);
});

it.each([[], ["Pilot"]])(
  "writes through no link the bot left where its folder should be",
  async (...inside) => {
    await writeFile(at("pilot", "a.txt"), "x");
    await mkdir(join(host.root, "elsewhere"));
    await rm(at("bot", ...inside), { recursive: true, force: true });
    await symlink(join(host.root, "elsewhere"), at("bot", ...inside));
    expect(await passPilotFiles("pilot", [{ name: "a.txt" }])).toEqual([
      { name: "a.txt", why: "failed" },
    ]);
    expect(await readdir(join(host.root, "elsewhere"))).toEqual([]);
  },
);

it("passes nothing to a later start of the bot's computer", async () => {
  await writeFile(at("pilot", "a.txt"), "x");
  host.boot = "start-2";
  expect(await passPilotFiles("pilot", [{ name: "a.txt" }])).toEqual([
    { name: "a.txt", why: "failed" },
  ]);
  expect(await readdir(at("bot"))).toEqual([]);
});
