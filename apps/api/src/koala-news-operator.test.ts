import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseKoalaNewsEntries, runKoalaNewsCommand } from "./koala-news-operator.js";

// Koala fork, bacheca «Novità» (21/11/2026): the operator's command checks every entry before
// anything reaches the board.
const entry = {
  key: "aggiornamento:2026-11-21:chat",
  title: "Chat condivisa",
  summary: "Una chat che vedono anche i colleghi",
  text: "Per le persone: … Per gli agenti: …",
  howTo: "Scrivi «Apri una chat con Jack».",
};

describe("koala-news.js publish", () => {
  it("reads one entry or a list, with the board's defaults", () => {
    expect(parseKoalaNewsEntries(JSON.stringify(entry))).toEqual({
      ok: true,
      entries: [{ ...entry, images: [] }],
    });
    const list = parseKoalaNewsEntries(JSON.stringify([entry, { ...entry, key: "altra" }]));
    expect(list.ok && list.entries.map((item) => item.key)).toEqual([entry.key, "altra"]);
  });

  it("refuses what is not a valid entry, saying which and why", () => {
    expect(parseKoalaNewsEntries("non è json")).toEqual({
      ok: false,
      error: "The entry is not valid JSON.",
    });
    expect(parseKoalaNewsEntries("[]")).toEqual({ ok: false, error: "No entry to publish." });
    const missing = parseKoalaNewsEntries(JSON.stringify([entry, { ...entry, title: "" }]));
    expect(missing).toMatchObject({ ok: false, error: expect.stringMatching(/^Entry 2: title/) });
    expect(parseKoalaNewsEntries(JSON.stringify([entry, entry]))).toEqual({
      ok: false,
      error: "Two entries share the same key.",
    });
    const outside = parseKoalaNewsEntries(
      JSON.stringify({ ...entry, images: [{ src: "https://example.com/a.png", alt: "Esterna" }] }),
    );
    expect(outside).toMatchObject({ ok: false, error: expect.stringContaining("images.0.src") });
    const spaced = parseKoalaNewsEntries(JSON.stringify({ ...entry, key: "Chiave Con Spazi" }));
    expect(spaced.ok).toBe(false);
  });

  it("checks a dry run without writing, and explains how it is used", async () => {
    const db = {} as never;
    expect(
      await runKoalaNewsCommand(db, ["publish", "--dry-run"], async () => JSON.stringify(entry)),
    ).toEqual({
      code: 0,
      out: [`would be published: ${entry.key}: Chat condivisa`],
      err: [],
    });
    expect((await runKoalaNewsCommand(db, ["remove"], async () => "")).code).toBe(2);
    expect((await runKoalaNewsCommand(db, ["unknown"], async () => "")).err[0]).toMatch(/^Usage/);
  });
});

describe("the entries of 21/11/2026", () => {
  it("are valid entries of the board, ten of them, each with «Come si usa»", () => {
    const raw = readFileSync(
      new URL("../../../docs/koala/bacheca-guida/novita-2026-11-21.json", import.meta.url),
      "utf8",
    );
    const parsed = parseKoalaNewsEntries(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.entries).toHaveLength(10);
    for (const entry of parsed.entries) {
      expect(entry.howTo, entry.key).not.toBe("");
      expect(entry.text, entry.key).toContain("**Per le persone.**");
      expect(entry.text, entry.key).toContain("**Per gli agenti.**");
      expect(`${entry.title} ${entry.summary} ${entry.text}`, entry.key).not.toMatch(/\bbots?\b/i);
    }
  });
});
