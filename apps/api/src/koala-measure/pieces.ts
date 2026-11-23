import type { MeasureChunk, MeasureUnit } from "./corpus.js";
import { measureChunks } from "./corpus.js";

/**
 * Koala fork, misura della memoria, parte 2: what text stands for a place when it is indexed.
 * The place a search returns stays the same (a message, a sheet); what changes is the text
 * that represents it. A message alone is often too small («Prezzo?»): it can be indexed
 * together with the turn it answers, or with its neighbours.
 */
export const MEASURE_CHAT_PIECES = ["singolo", "coppia", "finestra"] as const;
/**
 * - `singolo`: the message alone;
 * - `coppia`: question and answer together (a person's message with the agent's reply after
 *   it, an agent's message with the person's message before it);
 * - `finestra`: the message with the one before and the one after in the same chat.
 */
export type MeasureChatPieces = (typeof MEASURE_CHAT_PIECES)[number];
export const MEASURE_SHEET_PIECES = ["paragrafi", "titoli"] as const;
/** `paragrafi`: cut at paragraphs under a word limit. `titoli`: one piece per heading, with the sheet's title. */
export type MeasureSheetPieces = (typeof MEASURE_SHEET_PIECES)[number];

export type MeasurePiecesOptions = {
  chat?: MeasureChatPieces;
  sheets?: MeasureSheetPieces;
  /** False: every place is one piece, however long. */
  cut?: boolean;
};

const seqOf = (unit: MeasureUnit) => Number(unit.ref.locator.slice(1));

function chatTexts(units: readonly MeasureUnit[], pieces: MeasureChatPieces): Map<string, string> {
  const texts = new Map<string, string>();
  const chats = new Map<string, MeasureUnit[]>();
  for (const unit of units)
    if (unit.deposit === "chat")
      chats.set(unit.ref.source, [...(chats.get(unit.ref.source) ?? []), unit]);
  for (const messages of chats.values()) {
    messages.sort((a, b) => seqOf(a) - seqOf(b));
    for (const [index, message] of messages.entries()) {
      const before = messages[index - 1];
      const after = messages[index + 1];
      const parts =
        pieces === "finestra"
          ? [before, message, after]
          : pieces === "coppia"
            ? message.byPerson
              ? [message, after && !after.byPerson ? after : undefined]
              : [before?.byPerson ? before : undefined, message]
            : [message];
      texts.set(message.key, parts.flatMap((part) => (part ? [part.text] : [])).join("\n"));
    }
  }
  return texts;
}

/** A sheet by its headings: the opening, then each `##` section, each under the sheet's title. */
function sheetSections(text: string): string[] {
  const [title = ""] = text.split("\n");
  const sections = text.split(/\n(?=##\s)/);
  return sections.map((section, index) => (index === 0 ? section : `${title}\n${section}`));
}

export function measurePieces(
  units: readonly MeasureUnit[],
  options: MeasurePiecesOptions = {},
): MeasureChunk[] {
  const cut = options.cut ?? true;
  const chat = chatTexts(units, options.chat ?? "singolo");
  return units.flatMap((unit) => {
    const text = chat.get(unit.key) ?? unit.text;
    const parts =
      unit.deposit === "foglio" && options.sheets === "titoli"
        ? sheetSections(text).flatMap((section) => (cut ? measureChunks(section) : [section]))
        : cut
          ? measureChunks(text)
          : [text];
    return parts.map((part, index) => ({ id: `${unit.key}#${index}`, unit: unit.key, text: part }));
  });
}
