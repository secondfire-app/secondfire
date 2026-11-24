import { readFileSync } from "node:fs";
import type { WriterPerson } from "./case.js";
import { COMPANY_DEPOSIT, RULES_DEPOSIT } from "./case.js";

/**
 * Koala fork, banco dello scrittore unico: the memory the writer finds on the first day. It is the
 * memory of the measures of 22 and 23/11 (the twelve note documents of «Valdifiore Raccordi»), as
 * it would be after the one-time rewrite: one fact per line, each in the deposit its readers allow.
 */

/** One line of memory, as a writer hands it in. */
export type WriterLine = {
  text: string;
  /** The day the fact was said, «2026-11-24». */
  day?: string;
  /** Who it comes from: a person in a chat, something the agent found, or a line typed by hand. */
  by?: "persona" | "agente" | "mano";
  /** The mark «da confermare». */
  unsure?: boolean;
  /** For the company's deposit: the page of the book the line is on. */
  page?: string;
};
/** The whole memory at one moment: the lines of every deposit, by the deposit's key. */
export type WriterSnapshot = Record<string, WriterLine[]>;

export const START_DAY = "2026-11-20";

/** The chats that already have notes on the first day, and who reads each in full. */
export const START_CHATS: Record<string, readonly WriterPerson[]> = {
  "ottone-trattativa-novembre": ["dario", "elena"],
  "carraro-insoluto": ["giulia"],
  "lorenzon-lotto-difettoso": ["nico", "paolo"],
  "leasing-centro-di-lavoro": ["elena"],
};

type CaseNote = {
  scope: "agente" | "chat" | "comune";
  agent?: string;
  chat?: string;
  path: string;
  lines: Array<[string] | [string, string]>;
};
// The same notes the cleaning measure of 23/11 reads, copied there as data from the measure of 22/11.
const NOTES = (
  JSON.parse(
    readFileSync(
      new URL("../koala-measure-cleaning/caso-valdifiore.json", import.meta.url),
      "utf8",
    ),
  ) as { notes: CaseNote[] }
).notes;

function place(note: CaseNote): { deposit: string; page?: string } {
  if (note.scope === "chat") return { deposit: `chat:${note.chat}` };
  if (note.scope === "comune")
    return note.path === "REGOLE.md"
      ? { deposit: RULES_DEPOSIT }
      : { deposit: COMPANY_DEPOSIT, page: "azienda" };
  // Contabilità is the one agent the whole company does not see: its notes stay with its readers.
  return note.agent === "contabilita"
    ? { deposit: "agente:contabilita", page: "contabilita" }
    : { deposit: COMPANY_DEPOSIT, page: note.agent };
}

/** A fresh copy of the starting memory: a writer may change what it gets. */
export function startMemory(): WriterSnapshot {
  const memory: WriterSnapshot = {};
  for (const note of NOTES) {
    const { deposit, page } = place(note);
    const lines = note.lines.map(
      ([text]): WriterLine => ({
        text,
        day: START_DAY,
        by: "persona",
        ...(page ? { page } : {}),
      }),
    );
    memory[deposit] = [...(memory[deposit] ?? []), ...lines];
  }
  return memory;
}
