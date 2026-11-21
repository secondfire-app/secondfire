/**
 * Koala fork, nome suggerito (21/11/2026), approved by the owner. When an agent is made and its
 * role is chosen or written, Koala proposes an Italian person's name, which the person may change
 * or swap for another. Never a name another agent of the space already has, and as many women's
 * names as men's in the space. The list is here in the code: no outside service is asked.
 */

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
