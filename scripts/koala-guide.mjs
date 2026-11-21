#!/usr/bin/env node
// Koala fork, Guida di Koala (21/11/2026). One source, docs/guida/NN-<id>.md in Italian, read in
// two ways: the «Guida» page of the app (people) and the built-in «Koala» skill (agents). This
// script turns the chapters into packages/contracts/src/koala-guide.generated.ts, which both
// import; koala-guide.test.ts fails when the module and the chapters differ.
//   corepack pnpm koala:guida
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
export const GUIDE_DIR = path.join(ROOT, "docs/guida");
export const GUIDE_MODULE = path.join(ROOT, "packages/contracts/src/koala-guide.generated.ts");

const CHAPTER_FILE = /^(\d{2})-([a-z0-9-]+)\.md$/;
const AUDIENCES = new Set(["persone", "agenti"]);
const STATUSES = new Set(["pronto", "in-arrivo"]);

/** The frontmatter between the first two «---» lines: one «key: value» per line. */
function frontmatter(source, file) {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(source);
  if (!match) throw new Error(`${file}: the chapter starts with a --- block`);
  const fields = {};
  for (const line of match[1].split("\n")) {
    if (!line.trim()) continue;
    const colon = line.indexOf(":");
    if (colon < 1) throw new Error(`${file}: «${line}» is not «key: value»`);
    fields[line.slice(0, colon).trim()] = line
      .slice(colon + 1)
      .replace(/\s+#.*$/, "")
      .trim();
  }
  return { fields, body: source.slice(match[0].length).trim() };
}

/** Every chapter of the guide, in the order of its file number. */
export function readGuideChapters(dir = GUIDE_DIR) {
  const files = readdirSync(dir)
    .filter((name) => CHAPTER_FILE.test(name))
    .sort();
  const chapters = files.map((file) => {
    const [, order, slug] = CHAPTER_FILE.exec(file);
    const { fields, body } = frontmatter(readFileSync(path.join(dir, file), "utf8"), file);
    const chapter = {
      id: fields.id,
      order: Number(order),
      title: fields.titolo,
      audience: fields.pubblico,
      summary: fields.riassunto,
      status: fields.stato,
      updated: fields.aggiornato,
      body,
    };
    if (chapter.id !== slug) throw new Error(`${file}: id «${chapter.id}» differs from the name`);
    for (const [key, value] of Object.entries(chapter))
      if (value === undefined || value === "") throw new Error(`${file}: «${key}» is missing`);
    if (!AUDIENCES.has(chapter.audience))
      throw new Error(`${file}: pubblico is «persone» or «agenti»`);
    if (!STATUSES.has(chapter.status)) throw new Error(`${file}: stato is «pronto» or «in-arrivo»`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(chapter.updated))
      throw new Error(`${file}: aggiornato is a date AAAA-MM-GG`);
    return chapter;
  });
  const ids = new Set(chapters.map((chapter) => chapter.id));
  if (ids.size !== chapters.length) throw new Error("Two chapters share the same id");
  return chapters;
}

export function renderGuideModule(chapters) {
  return [
    "// Generato da scripts/koala-guide.mjs a partire da docs/guida/*.md: non modificarlo a mano.",
    "// Per aggiornarlo: corepack pnpm koala:guida",
    'import type { KoalaGuideChapter } from "./koala-guide.js";',
    "",
    `export const KOALA_GUIDE_CHAPTERS: readonly KoalaGuideChapter[] = ${JSON.stringify(chapters, null, 2)};`,
    "",
  ].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(GUIDE_MODULE, renderGuideModule(readGuideChapters()));
  execFileSync(path.join(ROOT, "node_modules/.bin/biome"), ["format", "--write", GUIDE_MODULE], {
    stdio: "inherit",
  });
  process.stdout.write(`Guida: ${readGuideChapters().length} capitoli in ${GUIDE_MODULE}\n`);
}
