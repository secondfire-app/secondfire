import { isRecord } from "../primitives/records.js";

const reads = {
  title: { label: "il titolo", group: "outline", expression: "document.title" },
  headings: {
    label: "le intestazioni",
    group: "outline",
    expression: "Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6'), h => h.innerText)",
  },
  text: { label: "il testo visibile", group: "text", expression: "document.body.innerText" },
} as const;

export const browserWorkLabels = {
  outline: "titolo e intestazioni",
  text: "testo visibile",
} as const;

// A closed command language. Never pass the submitted expression to Python or JavaScript.
export function browserRead(kind: string, args: unknown) {
  if (kind !== "browser_run" || !isRecord(args) || typeof args.code !== "string") return;
  if (Object.keys(args).some((key) => key !== "code" && key !== "timeoutMs")) return;
  if (
    args.timeoutMs !== undefined &&
    (typeof args.timeoutMs !== "number" ||
      !Number.isInteger(args.timeoutMs) ||
      args.timeoutMs < 1000 ||
      args.timeoutMs > 60000)
  )
    return;
  const match =
    /^page\.read_(title|headings|text)\("(https:\/\/[a-z0-9.-]{1,253}(?::[0-9]{1,5})?)"\)$/.exec(
      args.code,
    );
  if (!match || match[0] !== args.code) return;
  const site = match[2]!;
  if (URL.parse(site)?.origin !== site) return;
  const read = reads[match[1] as keyof typeof reads];
  const target = site + "#browser-work-v1-" + read.group;
  const title = "Leggere " + read.label + " su " + site + "?";
  const text =
    title +
    " Per questo lavoro puoi autorizzare più letture di " +
    browserWorkLabels[read.group] +
    " sullo stesso sito, fino alla fine del lavoro o per 30 minuti al massimo.";
  return { site, target, title, text, expression: read.expression };
}

export type BrowserRead = NonNullable<ReturnType<typeof browserRead>>;
