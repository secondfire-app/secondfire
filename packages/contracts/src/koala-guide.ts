import { KOALA_GUIDE_CHAPTERS } from "./koala-guide.generated.js";

/**
 * Koala fork, Guida di Koala (21/11/2026): one source in Italian (docs/guida/*.md), read by people
 * on the «Guida» page and by agents as the built-in «Koala» skill. The chapters reach the code
 * through koala-guide.generated.ts (scripts/koala-guide.mjs); nothing here repeats their text.
 */
export type KoalaGuideChapter = {
  /** Lowercase words with dashes; the link is /app/guide/<id>. */
  id: string;
  order: number;
  title: string;
  /** Who the chapter is written for. */
  audience: "persone" | "agenti";
  summary: string;
  /** «in-arrivo»: the function is still being built; the chapter says so. */
  status: "pronto" | "in-arrivo";
  updated: string;
  /** Markdown, with «##» parts. */
  body: string;
};

export { KOALA_GUIDE_CHAPTERS };

export const KOALA_GUIDE_PATH = "/app/guide";

export function koalaGuideChapter(id: string | undefined): KoalaGuideChapter | undefined {
  return id ? KOALA_GUIDE_CHAPTERS.find((chapter) => chapter.id === id) : undefined;
}

/** Lowercase, without accents: «Novità» and «novita» find each other. */
export function koalaGuideFold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

export type KoalaGuideHit = {
  chapter: KoalaGuideChapter;
  /** The part («##») where the words were found, when not in the title or summary. */
  section?: string;
  /** A short piece of text around the first word found. */
  excerpt: string;
};

function sections(body: string): Array<{ heading?: string; text: string }> {
  const parts: Array<{ heading?: string; text: string }> = [];
  let current: { heading?: string; text: string } = { text: "" };
  for (const line of body.split("\n")) {
    const heading = /^##\s+(.+)$/.exec(line);
    if (heading) {
      parts.push(current);
      current = { heading: heading[1]!.trim(), text: "" };
    } else current = { ...current, text: `${current.text}${line}\n` };
  }
  parts.push(current);
  return parts.filter((part) => part.heading || part.text.trim());
}

function plain(markdown: string): string {
  return markdown
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]*)\*\*/g, "$1")
    .replace(/^\s*[-*]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

function excerptAround(text: string, word: string, radius = 70): string {
  const clean = plain(text);
  const at = koalaGuideFold(clean).indexOf(word);
  if (at < 0) return clean.slice(0, radius * 2);
  const start = Math.max(0, at - radius);
  const end = Math.min(clean.length, at + word.length + radius);
  return `${start > 0 ? "…" : ""}${clean.slice(start, end).trim()}${end < clean.length ? "…" : ""}`;
}

/**
 * Chapters where every word of the query appears, best first: title, then summary, then text.
 * Each hit names the part of the chapter where the words are, so the page can link to it.
 */
export function koalaGuideSearch(
  query: string,
  chapters: readonly KoalaGuideChapter[] = KOALA_GUIDE_CHAPTERS,
): KoalaGuideHit[] {
  const words = koalaGuideFold(query).split(/\s+/).filter(Boolean).slice(0, 8);
  if (!words.length) return [];
  const hits: Array<KoalaGuideHit & { score: number }> = [];
  for (const chapter of chapters) {
    const head = koalaGuideFold(`${chapter.title} ${chapter.summary}`);
    const all = koalaGuideFold(`${chapter.title} ${chapter.summary} ${chapter.body}`);
    if (!words.every((word) => all.includes(word))) continue;
    if (words.every((word) => head.includes(word))) {
      const inTitle = words.every((word) => koalaGuideFold(chapter.title).includes(word));
      hits.push({ chapter, excerpt: chapter.summary, score: inTitle ? 3 : 2 });
      continue;
    }
    const part =
      sections(chapter.body).find((candidate) => {
        const text = koalaGuideFold(`${candidate.heading ?? ""} ${candidate.text}`);
        return words.every((word) => text.includes(word));
      }) ??
      sections(chapter.body).find((candidate) =>
        koalaGuideFold(`${candidate.heading ?? ""} ${candidate.text}`).includes(words[0]!),
      );
    hits.push({
      chapter,
      ...(part?.heading ? { section: part.heading } : {}),
      excerpt: excerptAround(part?.text ?? chapter.body, words[0]!),
      score: 1,
    });
  }
  return hits
    .sort((a, b) => b.score - a.score || a.chapter.order - b.chapter.order)
    .map(({ score: _score, ...hit }) => hit);
}

/** The id a part of a chapter gets on the page, so a link can open it: «Chat condivisa» → chat-condivisa. */
export function koalaGuideAnchor(heading: string): string {
  return koalaGuideFold(heading)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * The built-in «Koala» skill: the same guide, the chapters for agents first, then those for
 * people, so an agent can also explain the app with the words the people read.
 */
export function koalaGuideSkillBody(
  chapters: readonly KoalaGuideChapter[] = KOALA_GUIDE_CHAPTERS,
): string {
  const ordered = [
    ...chapters.filter((chapter) => chapter.audience === "agenti"),
    ...chapters.filter((chapter) => chapter.audience === "persone"),
  ];
  const chapter = (entry: KoalaGuideChapter) =>
    [
      `## ${entry.title}${entry.status === "in-arrivo" ? " (in arrivo)" : ""}`,
      `Per ${entry.audience === "agenti" ? "gli agenti" : "le persone"}. Pagina: ${KOALA_GUIDE_PATH}/${entry.id}`,
      entry.body.replace(/^##\s/gm, "### "),
    ].join("\n\n");
  return [
    "Guida di Koala: come funziona l'app e come lavori tu, agente. È la stessa Guida che le persone leggono nella pagina «Guida» dell'app; quando spieghi una funzione a una persona, usa queste parole e indica il capitolo con il suo link. Descrivi solo le funzioni di questa installazione: le parti segnate «In arrivo» non ci sono ancora.",
    ...ordered.map(chapter),
  ].join("\n\n");
}
