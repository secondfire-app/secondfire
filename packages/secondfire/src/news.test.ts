import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { readPilotNews } from "./news.js";

it("reads the operator’s current board, omitting scheduled entries", async () => {
  const dir = await mkdtemp(join(tmpdir(), "koala-news-"));
  const file = join(dir, "news.json");
  const entry = {
    key: "acero",
    publishedAt: "2026-12-01T10:00:00+01:00",
    title: "Pratiche di Acero",
    summary: "Le fonti si trovano nella pratica.",
    text: "Apri Acero e scegli Fonti.",
  };
  const now = Date.parse("2026-12-07T10:00:00Z");
  try {
    await writeFile(
      file,
      JSON.stringify([{ ...entry, key: "olmo", publishedAt: "2026-12-12T10:00:00+01:00" }, entry]),
    );
    expect(await readPilotNews(file, now)).toEqual([entry]);
    await writeFile(file, "[]");
    expect(await readPilotNews(file, now)).toEqual([]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
