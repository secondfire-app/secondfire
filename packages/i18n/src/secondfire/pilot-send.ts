import { t } from "@lingui/core/macro";
import { pilotCardTexts as wire } from "@rakazo/contracts";
import { pilotCardView } from "./pilot-card.js";

/** A value that still reads well beside its label. A longer one is shown under all of them. */
const ROW_MAX = 120;

type Field = { label: string; value: string };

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
  if (!said || start < 4 || !(enter || card[1] === wire.click)) return;

  // Nothing is left out but what the title and the button say by themselves.
  const notes: string[] = [];
  let doubt: string | undefined;
  let delicate: string | undefined;
  for (let at = 3; at < start; at += 1) {
    if (card[at] === wire.doubt) doubt = said[at];
    else if (card[at] === wire.delicate) delicate = said[at];
    else if (card[at] === wire.leads) notes.push(`${said[at]} ${said[++at]}`);
    else if (card[at] !== wire.submits) notes.push(said[at]!);
  }

  const page: string[] = [];
  const fields: { label: string[]; value: string[] }[] = [];
  const adds: string[] = [];
  let unseen = false;
  for (const line of card.slice(start + 1)) {
    const text = line.slice(2);
    if (line === wire.adds && !unseen) unseen = true;
    else if (unseen && line.startsWith("│ ")) adds.push(text);
    else if (unseen) return;
    else if (line.startsWith("▪ ") && !fields.length) page.push(text);
    else if (line.startsWith("▸ ")) fields.push({ label: [text], value: [] });
    else if (line.startsWith("│ ") && fields.length) fields.at(-1)!.value.push(text);
    else return;
  }
  const rows: Field[] = [];
  const texts: Field[] = [];
  for (const { label, value } of fields) {
    const long = value.length > 1 || value.join("").length > ROW_MAX;
    (long ? texts : rows).push({ label: label.join(" "), value: value.join("\n") });
  }
  if (!rows.length && !texts.length) return;
  if (delicate && !texts.length) notes.push(delicate);

  return {
    send: true as const,
    waiting: t`Waiting for you`,
    title: texts.length
      ? t({ message: "Send this message?", context: "computer command preview" })
      : t({ message: "Send this?", context: "computer command preview" }),
    // The site first: it is the one part of this line the page cannot choose.
    place: [said[0]!, ...page, enter ? `${said[1]}: ${said[2]}` : said[2]!].filter(Boolean),
    doubt,
    notes,
    rows,
    texts,
    adds: adds.length
      ? {
          title: t({
            message: "The page also sends this without showing it:",
            context: "computer command preview",
          }),
          text: adds.join("\n"),
        }
      : undefined,
    confirm: t({ message: "Send once", context: "computer command preview" }),
  };
}

export type PilotSendSummary = NonNullable<ReturnType<typeof pilotSendSummary>>;
