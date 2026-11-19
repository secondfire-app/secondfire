import { createHash } from "node:crypto";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  symlink,
  unlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ORPCError } from "@orpc/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryFiles } from "./memory-files.js";

vi.mock("node:fs/promises", async () => {
  const fs = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
  return {
    ...fs,
    unlink: vi.fn(fs.unlink),
    lstat: vi.fn(fs.lstat),
    rename: vi.fn(fs.rename),
  };
});
let sandbox: string;
let root: string;
let store: MemoryFiles;
beforeEach(async () => {
  sandbox = await mkdtemp(join(tmpdir(), "koala-memory-test-"));
  root = join(sandbox, "memory");
  await mkdir(root);
  await mkdir(join(root, "legale"));
  store = new MemoryFiles(root);
});
afterEach(async () => {
  vi.restoreAllMocks();
  for (const mock of [lstat, rename, unlink]) vi.mocked(mock).mockReset();
  await rm(sandbox, { recursive: true, force: true });
});

describe("memory files", () => {
  it("extracts title, first description, provenance and real relative markdown links", async () => {
    await mkdir(join(root, "amministrazione"));
    await writeFile(join(root, "legale/lezioni.md"), "# Lezioni");
    await writeFile(join(root, "amministrazione/fatture.md"), "# Fatture");
    await writeFile(
      join(root, "legale/cliente.md"),
      [
        "Detto da: Marta Bianchi",
        "Quando: 2026-11-15",
        "",
        "# Cliente inventato",
        "",
        "Una descrizione **breve**.",
        "",
        "## Accordi",
        "",
        "[Lezioni](lezioni.md) [Fatture](../amministrazione/fatture.md#oggi) [Ancora][f]",
        "[manca](manca.md) [esterno](https://example.test/x.md) ![immagine](finta.md)",
        "`[codice](finto.md)`",
        "```md",
        "[esempio](falso.md)",
        "```",
        "[f]: ../amministrazione/fatture.md",
        "Detto da: non è metadato",
      ].join("\n"),
    );
    const sheet = await store.read("legale/cliente.md");
    expect(sheet).toMatchObject({
      path: "legale/cliente.md",
      folder: "legale",
      title: "Cliente inventato",
      description: "Una descrizione breve.",
      saidBy: "Marta Bianchi",
      saidAt: "2026-11-15",
    });
    const listed = await store.list();
    expect(sheet.links.sort()).toEqual(["amministrazione/fatture.md", "legale/lezioni.md"]);
    expect(listed.sheets.find((item) => item.path === sheet.path)?.links.sort()).toEqual([
      "amministrazione/fatture.md",
      "legale/lezioni.md",
    ]);
    expect((await store.list("accordi")).sheets).toHaveLength(1);
    expect((await store.list("BREVE")).sheets).toHaveLength(1);
    expect((await store.list("cliente inventato")).sheets).toHaveLength(1);
    expect(sheet.body).toContain("## Accordi");
    expect(sheet.body).not.toContain("# Cliente inventato");
  });
  it("gives the map, the linked panel and the search the wiki links agents write", async () => {
    await mkdir(join(root, "koalamanager"));
    await writeFile(join(root, "README.md"), "# Indice\n\n[Progetto](koalamanager/progetto.md)");
    await writeFile(join(root, "koalamanager/progetto.md"), "# Progetto inventato");
    await writeFile(join(root, "koalamanager/lezioni.md"), "# Lezioni");
    await writeFile(join(root, "legale/limiti-e-cautele.md"), "# Limiti");
    await writeFile(
      join(root, "koalamanager/diario.md"),
      [
        "# Diario inventato",
        "",
        "Rimandi scritti da un agente.",
        "",
        "[[koalamanager/progetto]] [[legale/limiti-e-cautele.md|limiti]] [[lezioni#oggi]]",
        "[[README]] [[manca]] `[[codice]]`",
      ].join("\n"),
    );
    const expected = [
      "README.md",
      "koalamanager/lezioni.md",
      "koalamanager/progetto.md",
      "legale/limiti-e-cautele.md",
    ];
    expect((await store.read("koalamanager/diario.md")).links.sort()).toEqual(expected);
    const listed = await store.list();
    expect(
      listed.sheets.find((sheet) => sheet.path === "koalamanager/diario.md")?.links.sort(),
    ).toEqual(expected);
    expect(listed.sheets.find((sheet) => sheet.path === "README.md")?.links).toEqual([
      "koalamanager/progetto.md",
    ]);
    const searched = await store.list("rimandi");
    expect(searched.sheets.map((sheet) => [sheet.path, sheet.links.sort()])).toEqual([
      ["koalamanager/diario.md", expected],
    ]);
  });
  it.each([
    "../escape.md",
    "<absolute>",
    "legale/../escape.md",
    "legale/.secret.md",
    ".hidden/x.md",
    "legale/x.txt",
    "legale",
    "legale/x.md/child.md",
    "C:\\escape.md",
    "legale\\x.md",
    "legale/./x.md",
    "legale//x.md",
    "legale/x\0.md",
  ])("rejects unsafe path %s for reads and writes", async (path) => {
    if (path === "<absolute>") path = join(sandbox, "absolute.md");
    const before = (await readdir(sandbox)).sort();
    if (path === "legale/x.md/child.md")
      await writeFile(join(root, "legale/x.md"), "file, not a folder");
    await expect(store.read(path)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(store.write({ path, content: "x", expectedRevision: null })).rejects.toMatchObject(
      { code: "BAD_REQUEST" },
    );
    expect((await readdir(sandbox)).sort()).toEqual(before);
    expect((await readdir(root)).sort()).toEqual(["legale"]);
  });
  it("refuses symlink files and folders, including an outside sibling with the same prefix", async () => {
    const outside = `${root}-outside`;
    await mkdir(outside);
    try {
      await writeFile(join(outside, "secret.md"), "outside");
      await symlink(outside, join(root, "escape"));
      await symlink(join(outside, "secret.md"), join(root, "legale/link.md"));
      for (const path of ["escape/secret.md", "legale/link.md"]) {
        await expect(store.read(path)).rejects.toMatchObject({ code: "BAD_REQUEST" });
        await expect(
          store.write({ path, content: "changed", expectedRevision: null }),
        ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      }
      expect(await store.list()).toEqual({ sheets: [], skipped: 0 });
      expect(await readdir(outside)).toEqual(["secret.md"]);
      expect(await readFile(join(outside, "secret.md"), "utf8")).toBe("outside");
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });
  it("skips hidden files, hidden directories and non-markdown files", async () => {
    await mkdir(join(root, ".private"));
    await writeFile(join(root, ".private/note.md"), "hidden");
    await writeFile(join(root, "legale/.hidden.md"), "hidden");
    await writeFile(join(root, "legale/a.txt"), "text");
    await writeFile(join(root, "legale/a.md"), "visible");
    expect((await store.list()).sheets.map((sheet) => sheet.path)).toEqual(["legale/a.md"]);
  });
  it("bounds reads and writes at 256 KiB in UTF-8 bytes", async () => {
    const content = "è".repeat(131073);
    await writeFile(join(root, "legale/big.md"), content);
    await expect(store.read("legale/big.md")).rejects.toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
    await expect(
      store.write({ path: "legale/new.md", content, expectedRevision: null }),
    ).rejects.toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
    await writeFile(join(root, "legale/good.md"), "# Buono");
    const result = await store.list();
    expect(result.sheets.map((sheet) => sheet.path)).toEqual(["legale/good.md"]);
    expect(result.skipped).toBe(1);
  });
  it("refuses a listing larger than 2,000 sheets", async () => {
    for (let i = 0; i < 2001; i++) await writeFile(join(root, `legale/${i}.md`), "# Inventato");
    await expect(store.list()).rejects.toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
  });
  it("creates and atomically replaces a sheet, preserving an external edit on conflict", async () => {
    const first = await store.write({
      path: "nuovo/primo.md",
      content: "# Primo",
      expectedRevision: null,
    });
    const second = await store.write({
      path: first.path,
      content: "# Secondo",
      expectedRevision: first.revision,
    });
    expect(second.revision).not.toBe(first.revision);
    await expect(
      store.write({ path: first.path, content: "perso", expectedRevision: first.revision }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      store.write({ path: first.path, content: "perso", expectedRevision: null }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await writeFile(join(root, first.path), "# Cambiato dall'agente");
    await expect(
      store.write({ path: first.path, content: "perso", expectedRevision: second.revision }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await readFile(join(root, first.path), "utf8")).toBe("# Cambiato dall'agente");
    expect(await readdir(join(root, "nuovo"))).toEqual(["primo.md"]);
  });
  it("allows only one concurrent writer even through separate store instances", async () => {
    const first = await store.write({
      path: "legale/a.md",
      content: "prima",
      expectedRevision: null,
    });
    const results = await Promise.allSettled(
      [store, new MemoryFiles(root)].map((writer, i) =>
        writer.write({
          path: first.path,
          content: `versione ${i}`,
          expectedRevision: first.revision,
        }),
      ),
    );
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
  });
});

it("skips invalid files and retries a changing file only once", async () => {
  for (const name of ["good", "changing", "broken"])
    await writeFile(join(root, `legale/${name}.md`), `# ${name}`);
  await writeFile(join(root, "legale/bad:name.md"), "# Invalid");
  const original = store.read.bind(store);
  const attempts = new Map<string, number>();
  vi.spyOn(store, "read").mockImplementation(async (path, known) => {
    attempts.set(path, (attempts.get(path) ?? 0) + 1);
    if (path.includes("broken") || (path.includes("changing") && attempts.get(path) === 1))
      throw new ORPCError("CONFLICT");
    return original(path, known);
  });
  const result = await store.list("good");
  expect(result.sheets.map((sheet) => sheet.path)).toEqual(["legale/good.md"]);
  expect(result.skipped).toBe(2);
  expect(attempts.get("legale/changing.md")).toBe(2);
  expect(attempts.get("legale/broken.md")).toBe(2);
  expect(attempts.get("legale/bad:name.md")).toBe(1);
});
function lockPath(path: string) {
  return join(root, `.koala-memory-${createHash("sha256").update(path).digest("hex")}.lock`);
}
it("distinguishes an active writer from a stale content revision and recovers an abandoned lock", async () => {
  const path = "legale/busy.md",
    lock = lockPath(path);
  await mkdir(lock);
  await expect(
    store.write({ path, content: "# Nuovo", expectedRevision: null }),
  ).rejects.toMatchObject({ code: "MEMORY_BUSY", status: 423 });
  await utimes(lock, new Date(Date.now() - 61_000), new Date(Date.now() - 61_000));
  await expect(
    store.write({ path, content: "# Nuovo", expectedRevision: null }),
  ).resolves.toMatchObject({ title: "Nuovo" });
  await expect(lstat(lock)).rejects.toMatchObject({ code: "ENOENT" });
});
it("releases the lock even when temporary cleanup fails", async () => {
  const path = "legale/cleanup.md";
  const first = await store.write({ path, content: "# Prima", expectedRevision: null });
  vi.mocked(unlink).mockRejectedValueOnce(
    Object.assign(new Error("invented cleanup failure"), { code: "EACCES" }),
  );
  await expect(
    store.write({ path, content: "# Dopo", expectedRevision: first.revision }),
  ).rejects.toThrow("invented cleanup failure");
  await expect(lstat(lockPath(path))).rejects.toMatchObject({ code: "ENOENT" });
});
it("caps paths at eight segments, leaves no rejected parents, and ignores existing deep folders", async () => {
  const eight = "a/b/c/d/e/f/g/sheet.md";
  await expect(
    store.write({ path: eight, content: "# Otto", expectedRevision: null }),
  ).resolves.toMatchObject({ title: "Otto" });
  const before = await readdir(root);
  await expect(
    store.write({ path: "new/b/c/d/e/f/g/h/sheet.md", content: "x", expectedRevision: null }),
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  await expect(store.read("new/b/c/d/e/f/g/h/sheet.md")).rejects.toMatchObject({
    code: "BAD_REQUEST",
  });
  await expect(
    store.write({ path: "rejected/child/sheet.md", content: "x", expectedRevision: "stale" }),
  ).rejects.toMatchObject({ code: "CONFLICT" });
  expect(await readdir(root)).toEqual(before);
  const deep = join(root, ...Array.from({ length: 33 }, () => "deep"));
  await mkdir(deep, { recursive: true });
  await writeFile(join(deep, "sheet.md"), "# Profondo");
  expect((await store.list()).sheets.map((sheet) => sheet.path)).toEqual([eight]);
});
it.each(["missing", "file", "parent-file"])("maps a %s root to memory not found", async (kind) => {
  const target = join(sandbox, "unavailable");
  if (kind !== "missing") await writeFile(target, "inventato");
  const unavailable = new MemoryFiles(kind === "parent-file" ? join(target, "child") : target);
  for (const request of [
    () => unavailable.list(),
    () => unavailable.read("a.md"),
    () => unavailable.write({ path: "a.md", content: "x", expectedRevision: null }),
  ])
    await expect(request()).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "Memoria non trovata.",
    });
});
it("preserves existing permissions and uses umask for new files and directories", async () => {
  const path = "legale/shared.md";
  await writeFile(join(root, path), "# Prima");
  await chmod(join(root, path), 0o664);
  const first = await store.read(path);
  await store.write({ path, content: "# Dopo", expectedRevision: first.revision });
  expect((await lstat(join(root, path))).mode & 0o777).toBe(0o664);
  await store.write({ path: "new/shared.md", content: "# Nuovo", expectedRevision: null });
  expect((await lstat(join(root, "new/shared.md"))).mode & 0o777).toBe(0o666 & ~process.umask());
  expect((await lstat(join(root, "new"))).mode & 0o777).toBe(0o777 & ~process.umask());
});

it("lets only the owner of the observed stale lock publish when two cleaners race", async () => {
  const fs = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
  root = await fs.realpath(root);
  const path = "legale/race.md";
  const first = await store.write({ path, content: "# Originale", expectedRevision: null });
  const lock = lockPath(path);
  await mkdir(lock);
  await utimes(lock, new Date(Date.now() - 61_000), new Date(Date.now() - 61_000));
  // Keep the old inode allocated even after unlinking it, so reuse cannot disguise the new lock.
  const oldHandle = await fs.open(lock, "r");
  function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }
  const firstObserved = deferred();
  const bothObserved = deferred();
  const firstPublishing = deferred();
  const releaseFirst = deferred();
  let observations = 0;
  let publications = 0;
  vi.mocked(lstat).mockImplementation(async (...args) => {
    const stat = await fs.lstat(...args);
    if (args[0] === lock && observations < 2) {
      const observation = ++observations;
      if (observation === 1) {
        firstObserved.resolve();
        await bothObserved.promise;
      } else {
        bothObserved.resolve();
        await firstPublishing.promise;
      }
    }
    return stat;
  });
  vi.mocked(rename).mockImplementation(async (from, to) => {
    if (to === join(root, path) && ++publications === 1) {
      firstPublishing.resolve();
      await releaseFirst.promise;
    }
    return fs.rename(from, to);
  });
  const owner = store.write({ path, content: "# Primo", expectedRevision: first.revision });
  await firstObserved.promise;
  const contender = new MemoryFiles(root).write({
    path,
    content: "# Secondo",
    expectedRevision: first.revision,
  });
  const [second] = await Promise.allSettled([contender]);
  releaseFirst.resolve();
  const [firstResult] = await Promise.allSettled([owner]);
  await oldHandle.close();
  expect(second).toMatchObject({ status: "rejected", reason: { code: "MEMORY_BUSY" } });
  // A competing cleaner moved this owner's directory; releasing the missing path is harmless.
  expect(firstResult.status).toBe("fulfilled");
  expect(await readFile(join(root, path), "utf8")).toBe("# Primo");
});
it.each(["EACCES", "EPERM", "EISDIR"])(
  "counts a system read failure %s without hiding healthy sheets",
  async (code) => {
    await writeFile(join(root, "legale/healthy.md"), "# Sano");
    await writeFile(join(root, "legale/unreadable.md"), "# Non leggibile");
    const original = store.read.bind(store);
    vi.spyOn(store, "read").mockImplementation(async (path, known) => {
      if (path.endsWith("unreadable.md"))
        throw Object.assign(new Error("invented read failure"), { code });
      return original(path, known);
    });
    const result = await store.list();
    expect(result.skipped).toBe(1);
    expect(result.sheets.map((sheet) => sheet.path)).toEqual(["legale/healthy.md"]);
  },
);
it("does not count a sheet that disappeared after scanning as unreadable", async () => {
  await writeFile(join(root, "legale/gone.md"), "# Scomparso");
  await writeFile(join(root, "legale/healthy.md"), "# Sano");
  const original = store.read.bind(store);
  vi.spyOn(store, "read").mockImplementation(async (path, known) => {
    if (path.endsWith("gone.md")) await rm(join(root, path));
    return original(path, known);
  });
  const result = await store.list();
  expect(result.skipped).toBe(0);
  expect(result.sheets.map((sheet) => sheet.path)).toEqual(["legale/healthy.md"]);
});
