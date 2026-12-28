import { t } from "@lingui/core/macro";
import { pilotCardTexts as wire } from "@secondfire/contracts";
import { pilotCardView } from "./pilot-card.js";

/** A value that still reads well beside its label. A longer one is shown under all of them. */
const ROW_MAX = 120;

type Field = { label: string; value: string };
type Lines = { label: string; value: string[] };

/**
 * The card of a send, taken apart: who and what in rows, then the whole text. Every line of the
 * card is in here. A card with a line this does not know is shown as it came instead.
 */
export function pilotSendSummary(block?: { text: string; detail?: string }) {
  if (block?.text !== wire.step || !block.detail) return;
  const card = block.detail.split("\n");
  const said = pilotCardView(block)?.detail.split("\n");
  const start = card.indexOf(wire.draft);
  const enter = card[1] === wire.enter;
  // A page that moved has no line for a control.
  const moved = card[1] === wire.scroll;
  const first = moved ? 2 : 3;
  if (!said || start <= first || !(enter || moved || card[1] === wire.click)) return;

  // Nothing is left out but what the title and the button say by themselves.
  const notes: string[] = [];
  let doubt: string | undefined;
  let delicate: string | undefined;
  for (let at = first; at < start; at += 1) {
    if (card[at] === wire.doubt) doubt = said[at];
    else if (card[at] === wire.delicate) delicate = said[at];
    else if (card[at] === wire.leads) notes.push(`${said[at]} ${said[++at]}`);
    else if (card[at] !== wire.submits) notes.push(said[at]!);
  }

  // A title of ours is written once, and every line of a page has a sign before it.
  const says = (line: string) => said[card.indexOf(line)] ?? line;
  const page: string[] = [];
  // The parts of a card, in the order the server writes them.
  const parts = { draft: [] as Lines[], adds: [] as Lines[], quiet: [] as Lines[] };
  const address: string[] = [];
  let part: "draft" | "address" | "adds" | "quiet" = "draft";
  for (let at = start + 1; at < card.length; at += 1) {
    const line = card[at]!;
    const text = line.slice(2);
    const into = part === "address" ? undefined : parts[part];
    if (line === wire.address && part === "draft") part = "address";
    else if (line === wire.adds && part !== "adds" && part !== "quiet") part = "adds";
    else if (line === wire.quiet && part !== "quiet") part = "quiet";
    else if (line.startsWith("▪ ") && part === "draft" && !parts.draft.length) page.push(text);
    else if (line.startsWith("▸ ") && into) into.push({ label: text, value: [] });
    else if (line.startsWith("│ ") && !into) address.push(text);
    else if (line.startsWith("│ ") && into?.length) into.at(-1)!.value.push(text);
    else if (line.startsWith("◦ ") && into?.length && part !== "draft")
      into.at(-1)!.value.push(said[at]!.slice(2));
    else return;
  }
  const rows: Field[] = [];
  const texts: Field[] = [];
  for (const { label, value } of parts.draft) {
    const long = value.length > 1 || value.join("").length > ROW_MAX;
    (long ? texts : rows).push({ label, value: value.join("\n") });
  }
  const under = (title: string, lines: Lines[]) =>
    lines.length
      ? { title, rows: lines.map(({ label, value }) => ({ label, value: value.join("\n") })) }
      : undefined;
  if (!rows.length && !texts.length && !parts.adds.length && !parts.quiet.length) return;
  if (delicate && !texts.length) notes.push(delicate);

  return {
    send: true as const,
    waiting: t`Waiting for you`,
    title: texts.length
      ? t({ message: "Send this message?", context: "computer command preview" })
      : t({ message: "Send this?", context: "computer command preview" }),
    // The site first: it is the one part of this line the page cannot choose.
    place: [said[0]!, ...page, enter ? `${said[1]}: ${said[2]}` : said[first - 1]!].filter(Boolean),
    doubt,
    notes,
    rows,
    texts,
    address: address.length ? { title: says(wire.address), value: address.join("\n") } : undefined,
    adds: under(says(wire.adds), parts.adds),
    /** Shown when the person asks for them: nothing in here changes what the message says. */
    quiet: under(says(wire.quiet), parts.quiet),
    confirm: t({ message: "Send once", context: "computer command preview" }),
  };
}

export type PilotSendSummary = NonNullable<ReturnType<typeof pilotSendSummary>>;
