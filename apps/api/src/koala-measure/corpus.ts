import type { KoalaExamPassageRef } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { koalaPracticeMemoryItems, runAsSystem, runAsTenant } from "@rakazo/db";
import { MemoryFiles } from "../memory-files.js";
import type { MeasureDeposit, MeasurePerson } from "./case/index.js";
import { measureSources } from "./case/index.js";
import type { MeasureSeed } from "./seed.js";

/**
 * Koala fork, misura della memoria: the single search point written for the measure. It reads
 * every store the way the product reads it (messages and notes through the database client,
 * which opens sealed rows; sheets from their folder; practice memory through the reader that
 * leaves out superseded and revoked rows) and gives one list of places to search.
 */
export type MeasureUnit = {
  /** `source|version|locator`: the place, as one string. */
  key: string;
  ref: KoalaExamPassageRef;
  deposit: MeasureDeposit;
  text: string;
  day: string | null;
  readers: readonly MeasurePerson[] | "tutti";
  /** For a message: whether a person wrote it. */
  byPerson?: boolean;
};
/** A piece of a place: long texts are cut, a short one is its only piece. */
export type MeasureChunk = { id: string; unit: string; text: string };

export const measureRefKey = (ref: KoalaExamPassageRef) =>
  `${ref.source}|${ref.version}|${ref.locator}`;

/** Words in a piece, at most. Long sheets and long messages are cut at paragraphs. */
export const MEASURE_CHUNK_WORDS = 90;

/**
 * Cuts a text into pieces of at most `limit` words, at blank lines and headings first, then
 * at sentences. A heading stays with the paragraph under it.
 */
export function measureChunks(text: string, limit = MEASURE_CHUNK_WORDS): string[] {
  const count = (value: string) => value.split(/\s+/).filter(Boolean).length;
  if (count(text) <= limit) return [text];
  const paragraphs = text
    .split(/\n\s*\n|\n(?=#{1,6}\s)/)
    .map((part) => part.trim())
    .filter(Boolean)
    .flatMap((part) =>
      count(part) <= limit ? [part] : (part.match(/[^.!?\n]+[.!?]*\n?/g) ?? [part]),
    );
  const chunks: string[] = [];
  let current = "";
  for (const part of paragraphs) {
    const heading = /^#{1,6}\s/.test(current) && !current.includes("\n");
    if (current && !heading && count(current) + count(part) > limit) {
      chunks.push(current);
      current = part;
    } else current = current ? `${current}\n${part}` : part;
  }
  if (current) chunks.push(current);
  return chunks;
}

export function measureChunksOf(units: readonly MeasureUnit[], cut = true): MeasureChunk[] {
  return units.flatMap((unit) =>
    (cut ? measureChunks(unit.text) : [unit.text]).map((text, index) => ({
      id: `${unit.key}#${index}`,
      unit: unit.key,
      text,
    })),
  );
}

/** What a person may read: everybody's places, and the chats she is a reader of. */
export function measureReadable(
  units: readonly MeasureUnit[],
  person: MeasurePerson,
): MeasureUnit[] {
  return units.filter((unit) => unit.readers === "tutti" || unit.readers.includes(person));
}

const messageText = (blocks: unknown) =>
  (Array.isArray(blocks) ? blocks : [])
    .flatMap((block: { kind?: string; text?: string }) =>
      block?.kind === "text" && typeof block.text === "string" ? [block.text] : [],
    )
    .join("\n");

/** Reads the loaded case back from the stores, as the product would for the person who asks. */
export async function readMeasureCorpus(
  prisma: PrismaClient,
  seed: MeasureSeed,
): Promise<MeasureUnit[]> {
  // Who reads what and when it was said come from the case, by place: see seed.ts.
  const known = new Map(measureSources().units.map((unit) => [measureRefKey(unit.ref), unit]));
  const units: MeasureUnit[] = [];
  const add = (ref: KoalaExamPassageRef, deposit: MeasureDeposit, text: string) => {
    const key = measureRefKey(ref);
    const place = known.get(key);
    units.push({
      key,
      ref,
      deposit,
      text,
      day: place?.day ?? null,
      readers: place?.readers ?? "tutti",
      byPerson: place?.byPerson,
    });
  };
  await runAsSystem("misura: lettura dei depositi", async () => {
    const messages = await prisma.message.findMany({
      where: { id: { in: [...seed.refs.message.keys()] } },
      select: { id: true, blocks: true },
    });
    for (const message of messages)
      add(seed.refs.message.get(message.id)!, "chat", messageText(message.blocks));
    const documents = await prisma.memoryDocument.findMany({
      where: { id: { in: [...seed.refs.document.keys()] } },
      select: { id: true, content: true },
    });
    for (const document of documents)
      for (const [index, line] of document.content.split("\n").entries())
        add(
          {
            source: seed.refs.document.get(document.id)!,
            version: 1,
            locator: `riga ${index + 1}`,
          },
          "appunti",
          line.replace(/^- /, ""),
        );
  });
  const files = new MemoryFiles(seed.sheetsDirectory);
  for (const sheet of (await files.list()).sheets) {
    const document = await files.read(sheet.path);
    add(
      { source: `foglio:${sheet.path}`, version: 1, locator: "foglio" },
      "foglio",
      `${document.title}\n${document.description}\n${document.body}`,
    );
  }
  const scope = { spaceId: seed.spaceId, userId: seed.askerId };
  const items = await runAsTenant(scope, () =>
    koalaPracticeMemoryItems(prisma, scope, { practiceId: seed.practiceId }),
  );
  for (const item of items) {
    const ref = seed.refs[item.kind].get(item.id);
    if (ref) add(ref, "pratica", item.text);
  }
  return units.sort((a, b) => a.key.localeCompare(b.key));
}
