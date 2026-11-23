import type { KoalaExamPassageRef } from "@rakazo/core";
import { CHATS_CLIENTI } from "./chats-clienti.js";
import { CHATS_DIREZIONE } from "./chats-direzione.js";
import { CHATS_FORNITORI } from "./chats-fornitori.js";
import { CHATS_OTTONE } from "./chats-ottone.js";
import { CHATS_PRODUZIONE } from "./chats-produzione.js";
import { CHATS_RUMORE_1 } from "./chats-rumore-1.js";
import { CHATS_RUMORE_2 } from "./chats-rumore-2.js";
import { CHATS_RUMORE_3 } from "./chats-rumore-3.js";
import { NOTES } from "./notes.js";
import { PRACTICE } from "./practice.js";
import { SHEETS_1 } from "./sheets-1.js";
import { SHEETS_2 } from "./sheets-2.js";
import type {
  MeasureChat,
  MeasureChatKind,
  MeasureNoteDocument,
  MeasurePerson,
  MeasureSpeaker,
} from "./types.js";
import { MEASURE_PEOPLE } from "./types.js";

export * from "./types.js";

/** A message as it is loaded: its place in the chat, its moment, and whether it is filler. */
export type MeasureLoadedMessage = {
  /** 1-based position in the chat: the locator is `m<seq>`. */
  seq: number;
  who: MeasureSpeaker;
  byPerson: boolean;
  text: string;
  /** ISO moment, invented: the chat's day, a few minutes after the message before. */
  at: string;
  label?: string;
  filler: boolean;
};
export type MeasureLoadedChat = Omit<MeasureChat, "lines"> & { messages: MeasureLoadedMessage[] };

/**
 * Short turns that carry nothing: real chats are full of them. A generator with a fixed seed
 * puts a pair (the person, then the agent) after some of the agent's messages, so the case
 * reaches the size of a real store without a thousand hand-written «ok».
 */
const FILLER: ReadonlyArray<readonly [person: string, agent: string]> = [
  ["Ok, grazie.", "Di niente."],
  ["Perfetto.", "A disposizione."],
  ["Ricevuto.", "Bene."],
  ["Va bene così.", "D'accordo."],
  ["Grazie mille.", "Figurati."],
  ["Chiaro.", "Se serve altro, scrivimi."],
  ["Ottimo.", "Resto qui."],
  ["Ok.", "Fatto."],
  ["Capito, grazie.", "Prego."],
  ["Bene, a dopo.", "A dopo."],
  ["Poi ti dico.", "Va bene, aspetto."],
  ["Ci penso e ti faccio sapere.", "Certo, quando vuoi."],
  ["Un attimo che controllo.", "Con calma."],
  ["Scusa, ero al telefono.", "Nessun problema."],
  ["Torno fra poco.", "Ti aspetto qui."],
  ["Lo guardo stasera.", "Te lo lascio in cima."],
];
/** How often a filler pair follows an agent's message. Chosen once, to pass 1.500 messages. */
const FILLER_RATE = 0.42;

/** Mulberry32: a small generator, the same numbers on every machine. */
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
function seedOf(text: string) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++)
    hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return hash >>> 0;
}
const isPerson = (who: MeasureSpeaker): who is MeasurePerson => who in MEASURE_PEOPLE;

function load(chat: MeasureChat): MeasureLoadedChat {
  const next = random(seedOf(chat.key));
  const messages: MeasureLoadedMessage[] = [];
  let day = chat.day;
  let minute = 8 * 60 + Math.floor(next() * 240);
  const push = (who: MeasureSpeaker, text: string, label: string | undefined, filler: boolean) => {
    minute += 1 + Math.floor(next() * 6);
    const clock = `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
    messages.push({
      seq: messages.length + 1,
      who,
      byPerson: isPerson(who),
      text,
      at: `${day}T${clock}:00.000Z`,
      label,
      filler,
    });
  };
  for (const [index, line] of chat.lines.entries()) {
    if (typeof line === "string") {
      day = line;
      minute = 8 * 60 + Math.floor(next() * 240);
      continue;
    }
    const [who, text, label] = line;
    push(who, text, label, false);
    const following = chat.lines[index + 1];
    // Only after an agent's message that the same day goes on from, or that ends the chat.
    if (isPerson(who) || typeof following === "string" || next() >= FILLER_RATE) continue;
    const [person, agent] = FILLER[Math.floor(next() * FILLER.length)]!;
    push(chat.owner, person, undefined, true);
    push(who, agent, undefined, true);
  }
  const { lines: _lines, ...rest } = chat;
  return { ...rest, messages };
}

const CHATS: readonly MeasureChat[] = [
  ...CHATS_OTTONE,
  ...CHATS_FORNITORI,
  ...CHATS_CLIENTI,
  ...CHATS_PRODUZIONE,
  ...CHATS_DIREZIONE,
  ...CHATS_RUMORE_1,
  ...CHATS_RUMORE_2,
  ...CHATS_RUMORE_3,
];

/** How a note document is named as a source. */
export function measureNoteSource(document: MeasureNoteDocument): string {
  if (document.scope === "agente") return `appunti:agente/${document.agent}/${document.path}`;
  if (document.scope === "chat") return `appunti:chat/${document.chat}/${document.path}`;
  return `appunti:comune/${document.path}`;
}

/** How a passage is named in a label: «Art. 5», «A2», or its first three words. */
export function measurePassageOpening(text: string): string {
  return text.includes(" - ") ? text.split(" - ")[0]! : text.split(/\s+/).slice(0, 3).join(" ");
}

/** Whether a passage is the one a fact names: «Art. 2» is not «Art. 21». */
export function measurePassageMatches(text: string, start: string): boolean {
  return text.includes(" - ") ? measurePassageOpening(text) === start : text.startsWith(start);
}

export const MEASURE_CASE = {
  company: "Valdifiore Raccordi S.r.l.",
  chats: CHATS.map(load),
  sheets: [...SHEETS_1, ...SHEETS_2],
  notes: NOTES,
  practice: PRACTICE,
} as const;

export type MeasureDeposit = "chat" | "foglio" | "appunti" | "pratica";
export type MeasureSourceUnit = {
  deposit: MeasureDeposit;
  ref: KoalaExamPassageRef;
  /** The text a person reads there: what a question's words are compared with. */
  text: string;
  /** The day it was said or written, «2026-10-30», when the case knows it. */
  day: string | null;
  /** Who can read it: everybody in the space, or the people of a chat. */
  readers: readonly MeasurePerson[] | "tutti";
  /** For a message: whether a person wrote it (true) or an agent (false). */
  byPerson?: boolean;
};

const everyone = Object.keys(MEASURE_PEOPLE) as MeasurePerson[];
/** Who reads a chat: its owner and the people it is shared with; a group is its owner's. */
export function measureChatReaders(chat: {
  kind: MeasureChatKind;
  owner: MeasurePerson;
  sharedWith: readonly MeasurePerson[];
}): readonly MeasurePerson[] {
  return [chat.owner, ...chat.sharedWith.filter((person) => person !== chat.owner)];
}

/**
 * Every place of the case a search can return, and the labels the questions use for them.
 * A label is: a message's or a note's own label; a sheet's path; a fact's label (`f-…`); an
 * episode's label (`e-…`); a passage as `source@version#opening words`.
 */
export function measureSources() {
  const units: MeasureSourceUnit[] = [];
  const byLabel = new Map<string, MeasureSourceUnit>();
  const name = (label: string, unit: MeasureSourceUnit) => {
    if (byLabel.has(label)) throw new Error(`Etichetta ripetuta nel caso: ${label}`);
    byLabel.set(label, unit);
  };
  for (const chat of MEASURE_CASE.chats)
    for (const message of chat.messages) {
      const unit: MeasureSourceUnit = {
        deposit: "chat",
        ref: { source: `chat:${chat.key}`, version: 1, locator: `m${message.seq}` },
        text: message.text,
        day: message.at.slice(0, 10),
        readers: measureChatReaders(chat),
        byPerson: message.byPerson,
      };
      units.push(unit);
      if (message.label) name(message.label, unit);
    }
  for (const sheet of MEASURE_CASE.sheets) {
    const unit: MeasureSourceUnit = {
      deposit: "foglio",
      ref: { source: `foglio:${sheet.path}`, version: 1, locator: "foglio" },
      text: `${sheet.title}\n${sheet.description}\n${sheet.body}`,
      day: sheet.saidAt ?? null,
      readers: "tutti",
    };
    units.push(unit);
    name(sheet.path, unit);
  }
  for (const document of MEASURE_CASE.notes) {
    const chat = MEASURE_CASE.chats.find((item) => item.key === document.chat);
    if (document.scope === "chat" && !chat)
      throw new Error(`Appunti di una chat che non c'è: ${document.chat}`);
    for (const [index, [text, label]] of document.lines.entries()) {
      const unit: MeasureSourceUnit = {
        deposit: "appunti",
        ref: { source: measureNoteSource(document), version: 1, locator: `riga ${index + 1}` },
        text,
        day: null,
        readers: chat ? measureChatReaders(chat) : "tutti",
      };
      units.push(unit);
      if (label) name(label, unit);
    }
  }
  const practice = MEASURE_CASE.practice;
  for (const source of practice.sources)
    for (const [versionIndex, version] of source.versions.entries())
      for (const [index, text] of version.passages.entries()) {
        const unit: MeasureSourceUnit = {
          deposit: "pratica",
          ref: {
            source: `pratica:${source.key}`,
            version: versionIndex + 1,
            locator: `passaggio ${index + 1}`,
          },
          text,
          day: version.date,
          readers: everyone,
        };
        units.push(unit);
        name(`${source.key}@${versionIndex + 1}#${measurePassageOpening(text)}`, unit);
      }
  for (const fact of practice.facts) {
    const unit: MeasureSourceUnit = {
      deposit: "pratica",
      ref: { source: `fatto:${fact.label}`, version: 1, locator: "fatto" },
      text: fact.statement,
      day: null,
      readers: everyone,
    };
    units.push(unit);
    name(fact.label, unit);
  }
  for (const episode of practice.episodes) {
    const unit: MeasureSourceUnit = {
      deposit: "pratica",
      ref: { source: `episodio:${episode.label}`, version: 1, locator: "episodio" },
      text: episode.text,
      day: episode.day,
      readers: everyone,
    };
    units.push(unit);
    name(episode.label, unit);
  }
  return { units, byLabel };
}
