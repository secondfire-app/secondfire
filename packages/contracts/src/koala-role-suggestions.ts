/**
 * Koala fork, ruolo suggerito (22/11/2026), asked by the owner: from what an agent is said to do
 * (its name, its description, its instructions) Koala proposes one to three of the common roles.
 * No model is asked: a table of words for each role, in Italian and in English, read here.
 * - A word ending in «*» matches any word that begins with it («contratt*»: contratto, contratti,
 *   contrattuale); any other word, or group of words, matches whole.
 * - A word in the name or in the description weighs three times one in the instructions: the
 *   description says what the agent is for, the instructions mention much else.
 * - Nothing is proposed when no word is found: the caller then shows no suggestion.
 */
import { KOALA_ROLE_CHOICES, koalaNameGender } from "./koala-agent-names.js";

export type KoalaRoleChoice = (typeof KOALA_ROLE_CHOICES)[number];

/** How many roles are proposed at most. */
export const KOALA_ROLE_IDEAS = 3;

export const KOALA_ROLE_KEYWORDS: Record<KoalaRoleChoice, readonly string[]> = {
  Coordinatore: [
    "coordin*",
    "capo progetto",
    "capoprogetto",
    "project manag*",
    "pianific*",
    "organizz*",
    "smist*",
    "deleg*",
    "assegn*",
    "priorit*",
    "roadmap",
    "orchestrat*",
    "team lead*",
    "assign*",
    "supervis*",
  ],
  Assistente: [
    "assistente",
    "assistant",
    "assistente personale",
    "personal assistant",
    "tuttofare",
    "aiutante",
    "factotum",
    "generalist*",
  ],
  Designer: [
    "design*",
    "grafic*",
    "graphic*",
    "logo",
    "loghi",
    "impagin*",
    "illustr*",
    "mockup",
    "wirefram*",
    "figma",
    "interfacc*",
    "layout",
    "tipografi*",
    "typograph*",
    "palette",
    "ux",
    "ui",
  ],
  Sviluppatore: [
    "svilupp*",
    "programmat*",
    "programmaz*",
    "codice",
    "software",
    "sito",
    "website",
    "frontend",
    "backend",
    "bug",
    "debug*",
    "deploy*",
    "database",
    "api",
    "github",
    "python",
    "javascript",
    "typescript",
    "develop*",
    "coding",
    "code",
    "engineer*",
  ],
  Redattore: [
    "redatt*",
    "redaz*",
    "articol*",
    "article*",
    "blog",
    "newsletter",
    "copywrit*",
    "copy",
    "testi",
    "contenut*",
    "content",
    "editorial*",
    "scrittura",
    "scrittore",
    "writer",
    "writing",
    "proofread*",
    "comunicato stampa",
    "comunicati stampa",
    "tradu*",
    "translat*",
  ],
  Legale: [
    "legal*",
    "contratt*",
    "contract*",
    "avvocat*",
    "lawyer*",
    "attorney*",
    "giuridic*",
    "normativ*",
    "clausol*",
    "clause*",
    "privacy",
    "gdpr",
    "compliance",
    "conformit*",
    "diritto",
    "nda",
  ],
  Amministrazione: [
    "amministra*",
    "admin*",
    "fattur*",
    "invoice*",
    "billing",
    "pagament*",
    "payment*",
    "fornitor*",
    "supplier*",
    "pratiche",
    "burocra*",
    "paperwork",
    "scadenzario",
    "sollecit*",
    "paghe",
    "payroll",
    "back office",
  ],
  Contabilità: [
    "contabil*",
    "accounting",
    "accountant*",
    "bookkeep*",
    "bilanc*",
    "balance sheet",
    "iva",
    "vat",
    "tasse",
    "tax",
    "taxes",
    "fiscal*",
    "commercialista",
    "prima nota",
    "riconcilia*",
    "reconcil*",
    "fattur*",
    "ledger",
    "f24",
  ],
  Commerciale: [
    "commercial*",
    "vendit*",
    "vendere",
    "vende",
    "sales",
    "sell*",
    "preventiv*",
    "offert*",
    "trattativ*",
    "prospect*",
    "lead",
    "leads",
    "crm",
    "pipeline",
    "outreach",
    "quote",
    "quotes",
  ],
  Marketing: [
    "marketing",
    "campagn*",
    "campaign*",
    "social",
    "instagram",
    "facebook",
    "linkedin",
    "tiktok",
    "pubblicit*",
    "advert*",
    "annunci",
    "ads",
    "seo",
    "brand",
    "promoz*",
    "promotion*",
    "sponsorizz*",
    "newsletter",
    "influencer*",
  ],
  "Assistenza clienti": [
    "assistenza clienti",
    "assistenza",
    "supporto",
    "support",
    "customer service",
    "customer care",
    "helpdesk",
    "help desk",
    "ticket*",
    "reclam*",
    "complaint*",
    "rimbors*",
    "refund*",
    "resi",
    "faq",
  ],
  Ricerca: [
    "ricerc*",
    "research*",
    "analis*",
    "analiz*",
    "analy*",
    "indagin*",
    "sondagg*",
    "survey*",
    "benchmark*",
    "competitor*",
    "concorren*",
    "fonti",
    "sources",
    "approfond*",
    "report",
  ],
  Segreteria: [
    "segret*",
    "secretar*",
    "agenda",
    "calendar*",
    "appuntament*",
    "appointment*",
    "riunion*",
    "meeting*",
    "prenot*",
    "booking*",
    "promemoria",
    "reminder*",
    "verbale",
    "verbali",
    "centralino",
    "telefonate",
    "trasfert*",
    "schedul*",
    "inbox",
    "posta",
  ],
};

/** Words that say «an agent» and nothing about a person: «Agente 3», «Nuovo bot». */
const GENERIC_NAME_WORDS = ["agente", "agent", "bot", "nuovo", "nuova", "new", "prova", "test"];

/** How much of the instructions is read: they can be very long and the start says the job. */
const INSTRUCTIONS_READ = 6000;
const WEIGHT = { name: 3, description: 3, instructions: 1 } as const;
/** One word in the instructions alone is not enough; one in the name or the description is. */
const ENOUGH = 2;
/** A word counts at most this many times in one text: a repeated word is still one subject. */
const REPEATS = 3;

/** Lower case and without accents, so «Contabilità» and «contabilita» are the same word. */
function plain(text: string): string {
  return text.toLocaleLowerCase("it").normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function pattern(word: string): RegExp {
  const prefix = word.endsWith("*");
  const body = plain(prefix ? word.slice(0, -1) : word)
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\s+/g, "\\s+");
  return new RegExp(`(?<![a-z0-9])${body}${prefix ? "" : "(?![a-z0-9])"}`, "g");
}

const PATTERNS = KOALA_ROLE_CHOICES.map((role) => ({
  role,
  patterns: KOALA_ROLE_KEYWORDS[role].map(pattern),
}));
const GENERIC = GENERIC_NAME_WORDS.map(pattern);

function hits(text: string, patterns: readonly RegExp[]): number {
  let found = 0;
  for (const word of patterns) found += Math.min(REPEATS, text.match(word)?.length ?? 0);
  return found;
}

/**
 * One to three roles for an agent, from its name, description and instructions; none when no
 * word of the table is found. The role the agent already has is never proposed.
 */
export function suggestKoalaRoles(input: {
  name?: string | null;
  description?: string | null;
  instructions?: string | null;
  /** The agent's role today, left out of the proposals. */
  current?: string | null;
  limit?: number;
}): KoalaRoleChoice[] {
  const texts = {
    name: plain(input.name ?? ""),
    description: plain(input.description ?? ""),
    instructions: plain((input.instructions ?? "").slice(0, INSTRUCTIONS_READ)),
  };
  const current = plain(input.current ?? "").trim();
  const scored = PATTERNS.map(({ role, patterns }, order) => ({
    role,
    order,
    score:
      WEIGHT.name * hits(texts.name, patterns) +
      WEIGHT.description * hits(texts.description, patterns) +
      WEIGHT.instructions * hits(texts.instructions, patterns),
  })).filter((entry) => entry.score >= ENOUGH && plain(entry.role) !== current);
  const best = Math.max(0, ...scored.map((entry) => entry.score));
  return scored
    .filter((entry) => entry.score * 3 >= best)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, Math.max(1, input.limit ?? KOALA_ROLE_IDEAS))
    .map((entry) => entry.role);
}

/**
 * Whether an agent has no person's name yet: its name is not one of the list and says a job or
 * «an agent» («Coordinatore sito web», «Legale», «Agente 3»). A name that says nothing of the
 * kind («Jack», «Koala») is taken as a person's name: Koala then proposes nothing.
 */
export function koalaAgentLacksPersonName(name: string): boolean {
  const text = plain(name).trim();
  if (!text || koalaNameGender(name)) return false;
  return hits(text, GENERIC) > 0 || PATTERNS.some(({ patterns }) => hits(text, patterns) > 0);
}
