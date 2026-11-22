/**
 * Koala fork, nome suggerito (21/11/2026), approved by the owner. When an agent is made and its
 * role is chosen or written, Koala proposes an Italian person's name, which the person may change
 * or swap for another. Never a name another agent of the space already has, and as many women's
 * names as men's in the space. The list is here in the code: no outside service is asked.
 */
import { oc } from "@orpc/contract";
import * as z from "zod";

export const KOALA_FEMALE_NAMES = [
  "Giulia",
  "Sara",
  "Chiara",
  "Francesca",
  "Martina",
  "Alessia",
  "Elena",
  "Laura",
  "Valentina",
  "Federica",
  "Silvia",
  "Paola",
  "Anna",
  "Marta",
  "Ilaria",
  "Elisa",
  "Giorgia",
  "Beatrice",
  "Camilla",
  "Aurora",
  "Alice",
  "Sofia",
  "Emma",
  "Greta",
  "Irene",
  "Noemi",
  "Serena",
  "Monica",
  "Roberta",
  "Claudia",
  "Simona",
  "Cristina",
  "Daniela",
  "Barbara",
  "Lucia",
  "Rita",
  "Teresa",
  "Carla",
  "Nadia",
  "Angela",
  "Bianca",
  "Ginevra",
  "Viola",
  "Matilde",
  "Agnese",
  "Lisa",
  "Eleonora",
  "Veronica",
  "Michela",
  "Arianna",
] as const;

export const KOALA_MALE_NAMES = [
  "Mario",
  "Luca",
  "Paolo",
  "Marco",
  "Andrea",
  "Giovanni",
  "Francesco",
  "Alessandro",
  "Matteo",
  "Lorenzo",
  "Davide",
  "Simone",
  "Stefano",
  "Riccardo",
  "Federico",
  "Giorgio",
  "Roberto",
  "Fabio",
  "Antonio",
  "Pietro",
  "Tommaso",
  "Filippo",
  "Gabriele",
  "Daniele",
  "Michele",
  "Nicola",
  "Alberto",
  "Massimo",
  "Claudio",
  "Enrico",
  "Emanuele",
  "Leonardo",
  "Edoardo",
  "Giacomo",
  "Vittorio",
  "Sergio",
  "Bruno",
  "Carlo",
  "Franco",
  "Diego",
  "Ivan",
  "Elia",
  "Samuele",
  "Valerio",
  "Raffaele",
  "Ettore",
  "Ugo",
  "Dario",
  "Cesare",
  "Guido",
] as const;

/** Roles offered when an agent is made; the person may also write their own. */
export const KOALA_ROLE_CHOICES = [
  "Coordinatore",
  "Assistente",
  "Designer",
  "Sviluppatore",
  "Redattore",
  "Legale",
  "Amministrazione",
  "Contabilità",
  "Commerciale",
  "Marketing",
  "Assistenza clienti",
  "Ricerca",
  "Segreteria",
] as const;

export type KoalaNameGender = "female" | "male";

const key = (name: string) => name.trim().toLocaleLowerCase("it");
const FEMALE = new Set<string>(KOALA_FEMALE_NAMES.map(key));
const MALE = new Set<string>(KOALA_MALE_NAMES.map(key));

/** Whether a name is one of the list's women's or men's names; null for any other name. */
export function koalaNameGender(name: string): KoalaNameGender | null {
  const first = key(name).split(/\s+/)[0] ?? "";
  if (FEMALE.has(first)) return "female";
  if (MALE.has(first)) return "male";
  return null;
}

/**
 * A free name for a new agent.
 * - Never one already in `taken` (the space's agents) nor one in `avoid` (the names just shown).
 * - From the side, women or men, that has fewer names among the space's agents; on a tie, either.
 * - With every name of the list taken, the first free «<name> 2», «<name> 3»…
 */
export function suggestKoalaAgentName(input: {
  taken: readonly string[];
  avoid?: readonly string[];
  random?: () => number;
}): string {
  const random = input.random ?? Math.random;
  const taken = new Set(input.taken.map(key));
  const avoided = new Set([...taken, ...(input.avoid ?? []).map(key)]);
  let women = 0;
  let men = 0;
  for (const name of input.taken) {
    const gender = koalaNameGender(name);
    if (gender === "female") women += 1;
    if (gender === "male") men += 1;
  }
  const order: KoalaNameGender[] =
    women < men
      ? ["female", "male"]
      : men < women
        ? ["male", "female"]
        : random() < 0.5
          ? ["female", "male"]
          : ["male", "female"];
  const list = (gender: KoalaNameGender): readonly string[] =>
    gender === "female" ? KOALA_FEMALE_NAMES : KOALA_MALE_NAMES;
  for (const pool of [avoided, taken]) {
    for (const gender of order) {
      const free = list(gender).filter((name) => !pool.has(key(name)));
      if (free.length) return free[Math.min(free.length - 1, Math.floor(random() * free.length))]!;
    }
  }
  const base = list(order[0]!)[0]!;
  for (let n = 2; ; n += 1) if (!taken.has(key(`${base} ${n}`))) return `${base} ${n}`;
}

// ---------------------------------------------------------------------------------------------
// Koala fork, nome dalla scheda (22/11/2026), asked by the owner: the names are also offered a
// few at a time, to choose from: in the name sheet of the agent's card, under the name of an
// agent that has no person's name yet, and beside a role that changes.
// ---------------------------------------------------------------------------------------------

/** How many names the name sheet shows at a time. */
export const KOALA_NAME_IDEAS = 6;

/** Role words that name a woman without ending in «-trice» or «-essa». */
const FEMALE_ROLE_WORDS = new Set(["segretaria", "avvocata", "impiegata", "grafica", "commessa"]);

/**
 * Whether the role's first word names a woman («Redattrice», «Segretaria»). A word like
 * «Coordinatore» says nothing: it is how the job is called, and most common roles are written so.
 */
export function koalaRoleIsFeminine(role: string): boolean {
  const word = key(role).split(/\s+/)[0] ?? "";
  return /(trice|essa)$/.test(word) || FEMALE_ROLE_WORDS.has(word);
}

/**
 * A repeatable sequence in place of Math.random, from a text: the same agent sees the same names
 * every time its card is drawn, until it asks for others.
 */
export function koalaSeededRandom(seed: string): () => number {
  let state = 2_166_136_261;
  for (let index = 0; index < seed.length; index += 1)
    state = Math.imul(state ^ seed.charCodeAt(index), 16_777_619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const LIST_NAME = new Map<string, string>(
  [...KOALA_FEMALE_NAMES, ...KOALA_MALE_NAMES].map((name) => [key(name), name]),
);

/**
 * The names of the list a space's agents already use, each written as the list writes it. An
 * agent with a surname or a number counts as its first name («Giulia Rossi» takes «Giulia»), and
 * «Giulia 2» also takes itself. Any other name («Legale», «Jack») is left out: the server gives
 * this list for a whole space, and it says nothing more than which list names are in use.
 */
export function koalaTakenListNames(names: readonly string[]): string[] {
  const found = new Set<string>();
  for (const name of names) {
    const [first = "", second, ...rest] = key(name).split(/\s+/);
    const listed = LIST_NAME.get(first);
    if (!listed) continue;
    found.add(listed);
    if (second && /^\d+$/.test(second) && !rest.length) found.add(`${listed} ${Number(second)}`);
  }
  return [...found];
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.min(index, Math.floor(random() * (index + 1)));
    const held = result[index]!;
    result[index] = result[other]!;
    result[other] = held;
  }
  return result;
}

/**
 * A few free names to choose from.
 * - Never a name of `taken` (the space's agents), nor one of `avoid` (the names already shown)
 *   while others are free.
 * - Women's and men's names take turns, so the names shown differ by one at most.
 * - The first is a woman's name when the role's word names a woman («Redattrice»); otherwise it
 *   is of the side that has fewer names among the space's agents; on a tie, either.
 * - With every name of the list taken: «<name> 2», «<name> 3»…
 */
export function suggestKoalaAgentNames(input: {
  taken: readonly string[];
  avoid?: readonly string[];
  role?: string;
  count?: number;
  random?: () => number;
}): string[] {
  const random = input.random ?? Math.random;
  const count = Math.max(1, input.count ?? KOALA_NAME_IDEAS);
  const exact = new Set(input.taken.map(key));
  const taken = new Set([...exact, ...koalaTakenListNames(input.taken).map(key)]);
  const avoided = new Set([...taken, ...(input.avoid ?? []).map(key)]);
  const free = (pool: ReadonlySet<string>) => ({
    female: KOALA_FEMALE_NAMES.filter((name) => !pool.has(key(name))),
    male: KOALA_MALE_NAMES.filter((name) => !pool.has(key(name))),
  });
  const fresh = free(avoided);
  const lists = fresh.female.length + fresh.male.length ? fresh : free(taken);
  let women = 0;
  let men = 0;
  for (const name of input.taken) {
    const gender = koalaNameGender(name);
    if (gender === "female") women += 1;
    if (gender === "male") men += 1;
  }
  const first: KoalaNameGender = koalaRoleIsFeminine(input.role ?? "")
    ? "female"
    : women < men
      ? "female"
      : men < women
        ? "male"
        : random() < 0.5
          ? "female"
          : "male";
  const other: KoalaNameGender = first === "female" ? "male" : "female";
  const queues = {
    female: shuffled(lists.female, random),
    male: shuffled(lists.male, random),
  };
  const names: string[] = [];
  while (names.length < count && (queues.female.length || queues.male.length)) {
    const turn = names.length % 2 === 0 ? first : other;
    const next = queues[turn].shift() ?? queues[turn === "female" ? "male" : "female"].shift();
    if (next) names.push(next);
  }
  if (names.length) return names;
  // The whole list is taken: numbered names, women's and men's in turn.
  const bases = { female: KOALA_FEMALE_NAMES, male: KOALA_MALE_NAMES };
  for (let n = 2; names.length < count; n += 1) {
    for (let index = 0; index < KOALA_FEMALE_NAMES.length && names.length < count; index += 1) {
      for (const gender of [first, other]) {
        const name = `${bases[gender][index]!} ${n}`;
        if (names.length < count && !exact.has(key(name))) names.push(name);
      }
    }
  }
  return names;
}

/**
 * The names of one page of proposals: the first page, or the one after «Altri nomi» was asked
 * `page` times. The same `seed` (the agent) gives the same pages, and a page never repeats a
 * name of the pages before it while other names are free.
 */
export function koalaNameIdeasPage(input: {
  taken: readonly string[];
  role?: string;
  seed: string;
  count?: number;
  page?: number;
}): string[] {
  let shown: string[] = [];
  let names: string[] = [];
  for (let index = 0; index <= Math.max(0, input.page ?? 0); index += 1) {
    names = suggestKoalaAgentNames({
      taken: input.taken,
      avoid: shown,
      role: input.role,
      count: input.count,
      random: koalaSeededRandom(`${input.seed}:${index}`),
    });
    shown = [...shown, ...names];
  }
  return names;
}

/**
 * The names of the list already used in the person's space, by any agent of it: also the ones the
 * person does not see and the archived ones, so that a proposed name is free for everybody. The
 * answer holds list names only (see koalaTakenListNames).
 */
export const koalaAgentNamesContract = {
  taken: oc.output(z.object({ names: z.array(z.string()) })),
};
