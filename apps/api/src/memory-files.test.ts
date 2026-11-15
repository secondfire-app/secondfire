import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryFiles } from "./memory-files.js";

let root: string;
let store: MemoryFiles;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "koala-memory-test-"));
  await mkdir(join(root, "legale"));
  store = new MemoryFiles(root);
});
afterEach(async () => rm(root, { recursive: true, force: true }));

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
    expect(listed.find((item) => item.path === sheet.path)?.links.sort()).toEqual([
      "amministrazione/fatture.md",
      "legale/lezioni.md",
    ]);
    expect(await store.list("accordi")).toHaveLength(1);
    expect(await store.list("BREVE")).toHaveLength(1);
    expect(await store.list("cliente inventato")).toHaveLength(1);
    expect(sheet.body).toContain("## Accordi");
    expect(sheet.body).not.toContain("# Cliente inventato");
  });
  it.each([
    "../escape.md",
    "/tmp/escape.md",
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
    if (path === "legale/x.md/child.md")
      await writeFile(join(root, "legale/x.md"), "file, not a folder");
    await expect(store.read(path)).rejects.toThrow();
    await expect(store.write({ path, content: "x", expectedRevision: null })).rejects.toThrow();
  });
  it("refuses symlink files and folders, including an outside sibling with the same prefix", async () => {
    const outside = `${root}-outside`;
    await mkdir(outside);
    try {
      await writeFile(join(outside, "secret.md"), "outside");
      await symlink(outside, join(root, "escape"));
      await symlink(join(outside, "secret.md"), join(root, "legale/link.md"));
      for (const path of ["escape/secret.md", "legale/link.md"]) {
        await expect(store.read(path)).rejects.toThrow();
        await expect(
          store.write({ path, content: "changed", expectedRevision: null }),
        ).rejects.toThrow();
      }
      expect(await store.list()).toEqual([]);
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
    expect((await store.list()).map((sheet) => sheet.path)).toEqual(["legale/a.md"]);
  });
  it("bounds reads and writes at 256 KiB in UTF-8 bytes", async () => {
    const content = "è".repeat(131073);
    await writeFile(join(root, "legale/big.md"), content);
    await expect(store.read("legale/big.md")).rejects.toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
    await expect(
      store.write({ path: "legale/new.md", content, expectedRevision: null }),
    ).rejects.toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
    await expect(store.list()).rejects.toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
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
