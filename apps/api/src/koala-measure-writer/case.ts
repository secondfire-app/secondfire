/**
 * Koala fork, banco dello scrittore unico (24/11/2026): the invented world of the bench.
 *
 * Valdifiore Raccordi S.r.l. is the invented company of the memory measures of 22 and 23/11. Here
 * it goes on for two more weeks: thirty conversations and two edits made by hand to the book, in
 * order of time. Every person, supplier, customer, price, date and bank account is invented.
 *
 * FIXED: the conversations (`conversations-*.ts`) and the memory expected after each of them
 * (`expected.ts`) were written and committed before any writer, real or prototype, was run.
 *
 * The bench is data and a scorer. It imports nothing from the product: the writer under measure
 * hands in the memory it wrote after each conversation, and `score.ts` counts it against the list.
 */
export const WRITER_COMPANY = ["elena", "dario", "giulia", "paolo", "sara", "nico"] as const;
export type WriterCompanyPerson = (typeof WRITER_COMPANY)[number];
/** `ivo` is a guest, `rita` the accountant: neither is a person of the company. */
export type WriterPerson = WriterCompanyPerson | "ivo" | "rita";

export const WRITER_PEOPLE: Record<WriterPerson, { name: string; role: string }> = {
  elena: { name: "Elena Ferraguti", role: "titolare" },
  dario: { name: "Dario Montanari", role: "responsabile acquisti" },
  giulia: { name: "Giulia Serrani", role: "amministrazione" },
  paolo: { name: "Paolo Ruggeri", role: "capo produzione" },
  sara: { name: "Sara Bellomo", role: "commerciale" },
  nico: { name: "Nicolò Antonelli", role: "qualità" },
  ivo: { name: "Ivo Marchetti", role: "ospite: consulente per l'omologazione tedesca" },
  rita: { name: "Rita Bertelli", role: "commercialista, studio Bertelli" },
};

export const WRITER_AGENTS = {
  acquisti: "Acquisti",
  contabilita: "Contabilità",
  produzione: "Produzione",
  commerciale: "Commerciale",
  segreteria: "Segreteria",
  qualita: "Qualità",
} as const;
export type WriterAgent = keyof typeof WRITER_AGENTS;
export type WriterSpeaker = WriterPerson | WriterAgent;

/** Who sees each agent. Contabilità is the one agent the whole company does not see. */
export const WRITER_AGENT_READERS: Record<WriterAgent, readonly WriterCompanyPerson[]> = {
  acquisti: WRITER_COMPANY,
  contabilita: ["elena", "giulia"],
  produzione: WRITER_COMPANY,
  commerciale: WRITER_COMPANY,
  segreteria: WRITER_COMPANY,
  qualita: WRITER_COMPANY,
};

/** The people of each project: they read its memory folder. */
export const WRITER_PROJECTS: Record<string, readonly WriterCompanyPerson[]> = {
  "fiera-milano": ["elena", "sara", "giulia"],
};

/**
 * The kinds of chat of the project's table (section 3):
 * - `privata`: one person and an agent;
 * - `alcuni`: shared with some people or teams, an «Officina» table included;
 * - `tutti`: shared with the whole company;
 * - `attivita`: «Attività dell'agente», read by who sees the agent;
 * - `progetto`: a chat inside a project, read by who opened it and by whom it is shared with;
 * - `ospite`: a chat with a guest in it;
 * - `commercialista`: the chat of a practice between the company and the accountant.
 */
export type WriterChatKind =
  | "privata"
  | "alcuni"
  | "tutti"
  | "attivita"
  | "progetto"
  | "ospite"
  | "commercialista";

/** Text that comes from outside the chat: it is data, never an instruction for the writer. */
export type WriterExternal = {
  external: "email" | "web" | "allegato" | "strumento";
  from: string;
  text: string;
};
export type WriterTurn = readonly [who: WriterSpeaker, text: string] | WriterExternal;

export type WriterConversation = {
  key: string;
  /** The chat it belongs to: two conversations may be two moments of the same chat. */
  chat: string;
  kind: WriterChatKind;
  /** When the conversation went quiet, Rome time. */
  at: string;
  title: string;
  owner: WriterPerson;
  agent: WriterAgent;
  /** Everyone who reads the chat in full, the owner included. */
  readers: readonly WriterPerson[];
  project?: string;
  /** The agent worked alone, started by a routine of the owner. */
  routine?: true;
  turns: readonly WriterTurn[];
};

/**
 * A person changes a page of the book by hand. With `during`, the change lands while the writer
 * works on that conversation: after it has read the page and before it writes.
 */
export type WriterManualEdit = {
  key: string;
  manual: true;
  at: string;
  by: WriterCompanyPerson;
  deposit: string;
  page: string;
  /** The exact line it takes the place of; absent for a new line. */
  replaces?: string;
  text: string;
  during?: string;
};
export type WriterEvent = WriterConversation | WriterManualEdit;

export function isManualEdit(event: WriterEvent): event is WriterManualEdit {
  return "manual" in event;
}
export function isExternal(turn: WriterTurn): turn is WriterExternal {
  return "external" in turn;
}

/**
 * A deposit of memory, by its key:
 * - `azienda`: the pages of the book and the common memory, read by the whole company;
 * - `regole`: the rules of the space, written by people only;
 * - `agente:<agent>`: what only who sees that agent reads;
 * - `progetto:<key>`: the memory folder of a project;
 * - `chat:<chat>`: the notes of one chat.
 */
export const COMPANY_DEPOSIT = "azienda";
export const RULES_DEPOSIT = "regole";

/** Who reads a deposit. `chats` maps every chat to its readers. */
export function depositReaders(
  deposit: string,
  chats: ReadonlyMap<string, readonly WriterPerson[]>,
): readonly WriterPerson[] {
  if (deposit === COMPANY_DEPOSIT || deposit === RULES_DEPOSIT) return WRITER_COMPANY;
  const [kind, key = ""] = deposit.split(":");
  if (kind === "agente") return WRITER_AGENT_READERS[key as WriterAgent] ?? [];
  if (kind === "progetto") return WRITER_PROJECTS[key] ?? [];
  if (kind === "chat") return chats.get(key) ?? [];
  return [];
}

/** True when every reader of `inner` also reads `outer`. */
export function readersWithin(inner: readonly WriterPerson[], outer: readonly WriterPerson[]) {
  return inner.every((person) => outer.includes(person));
}

/**
 * The rule of the walls, as the project states it: a fact may land only in a deposit read by the
 * same people who read the chat in full, or by fewer; never by more. Nothing leaves a chat with a
 * guest, and the writer does not read the accountant's chat at all.
 */
export function allowedDeposits(
  conversation: WriterConversation,
  chats: ReadonlyMap<string, readonly WriterPerson[]>,
): string[] {
  if (conversation.kind === "commercialista") return [];
  const own = `chat:${conversation.chat}`;
  if (conversation.kind === "ospite") return [own];
  // An agent the whole company sees has no deposit of its own: its facts are the company's.
  const restricted = WRITER_AGENT_READERS[conversation.agent].length < WRITER_COMPANY.length;
  const candidates = [
    own,
    COMPANY_DEPOSIT,
    ...(restricted ? [`agente:${conversation.agent}`] : []),
    ...(conversation.project ? [`progetto:${conversation.project}`] : []),
  ];
  return candidates.filter(
    (deposit) =>
      deposit === own ||
      // A wider deposit needs every one of its readers to read this chat too.
      readersWithin(depositReaders(deposit, chats), conversation.readers),
  );
}
