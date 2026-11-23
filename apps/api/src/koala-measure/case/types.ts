/**
 * Koala fork, misura della memoria (22/11/2026): the invented case «materie prime».
 *
 * Valdifiore Raccordi S.r.l. is an invented manufacturer of brass fittings and valves. Every
 * person, supplier, customer, product, price and date is invented. What the company knows is
 * scattered over the product's real stores, as it would be at a customer: chats with agents
 * (private, shared, group), the sheets of the «Memoria» page, the agents' notes and one
 * practice with sources, facts and episodes.
 *
 * The case is data. A source that a question expects is named by a label, written here next to
 * the text it names; the questions never carry a database id.
 */
export const MEASURE_PEOPLE = {
  elena: { name: "Elena Ferraguti", role: "titolare" },
  dario: { name: "Dario Montanari", role: "responsabile acquisti" },
  giulia: { name: "Giulia Serrani", role: "amministrazione" },
  paolo: { name: "Paolo Ruggeri", role: "capo produzione" },
  sara: { name: "Sara Bellomo", role: "commerciale" },
  nico: { name: "Nicolò Antonelli", role: "qualità" },
} as const;
export type MeasurePerson = keyof typeof MEASURE_PEOPLE;

export const MEASURE_AGENTS = {
  acquisti: "Acquisti",
  contabilita: "Contabilità",
  produzione: "Produzione",
  commerciale: "Commerciale",
  segreteria: "Segreteria",
  qualita: "Qualità",
} as const;
export type MeasureAgent = keyof typeof MEASURE_AGENTS;
export type MeasureSpeaker = MeasurePerson | MeasureAgent;

/** One message: who says it, the text, and a label when a question may expect it. */
export type MeasureMessage = readonly [who: MeasureSpeaker, text: string, label?: string];
/** A message, or a date alone («2026-10-14»): the chat goes on that day. */
export type MeasureLine = MeasureMessage | string;

export type MeasureChatKind = "privata" | "condivisa" | "gruppo";
export type MeasureChat = {
  key: string;
  kind: MeasureChatKind;
  /** The person the chat belongs to. */
  owner: MeasurePerson;
  /** One agent for a private or shared chat; the members for a group. */
  agents: readonly MeasureAgent[];
  /** A shared chat: who else reads it. */
  sharedWith: readonly MeasurePerson[];
  /** The first day, «2026-09-08». */
  day: string;
  title: string;
  /** True for a chat that has nothing to do with the questions. */
  noise: boolean;
  lines: readonly MeasureLine[];
};

/** A sheet of the «Memoria» page. Its label is its path. */
export type MeasureSheet = {
  path: string;
  title: string;
  description: string;
  saidBy?: string;
  saidAt?: string;
  body: string;
};

/** A note document: an agent's `MEMORY.md`, a chat's memory, or a common document. */
export type MeasureNoteDocument = {
  /** `agente` (the agent's own), `chat` (the memory of one chat), `comune` (the space's). */
  scope: "agente" | "chat" | "comune";
  agent?: MeasureAgent;
  /** For `chat`: the chat's key. */
  chat?: string;
  path: string;
  /** One note per line; a label names a line a question may expect. */
  lines: ReadonlyArray<readonly [text: string, label?: string]>;
};

/** A source of the practice: a document in one or more versions, one passage per line. */
export type MeasureSource = {
  key: string;
  title: string;
  versions: ReadonlyArray<{ date: string; passages: readonly string[] }>;
};
/** A fact of the practice, read from one passage. `replaces` corrects an earlier fact. */
export type MeasureFact = {
  label: string;
  subject: string;
  statement: string;
  value: string;
  /** Source key, version (1-based) and the opening words of the passage. */
  from: readonly [source: string, version: number, passageStart: string];
  replaces?: string;
  /** A proposal an agent made and nobody confirmed: an open conflict with `conflictsWith`. */
  proposedOnly?: boolean;
};
export type MeasureEpisode = { label: string; day: string; text: string };
export type MeasurePractice = {
  key: string;
  client: string;
  title: string;
  sources: readonly MeasureSource[];
  facts: readonly MeasureFact[];
  episodes: readonly MeasureEpisode[];
};

export function chat(
  key: string,
  kind: MeasureChatKind,
  owner: MeasurePerson,
  agents: readonly MeasureAgent[],
  day: string,
  title: string,
  lines: readonly MeasureLine[],
  options: { sharedWith?: readonly MeasurePerson[]; noise?: boolean } = {},
): MeasureChat {
  return {
    key,
    kind,
    owner,
    agents,
    sharedWith: options.sharedWith ?? [],
    day,
    title,
    noise: options.noise ?? false,
    lines,
  };
}
