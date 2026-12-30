import { ph, t } from "@lingui/core/macro";
import type { DashboardCardItem, MessageBlock } from "@secondfire/contracts";
import { AGENT_IMPORT_ASK_ACTION_ID } from "@secondfire/contracts";
import {
  hasReversingMarks,
  isQuestionAskBlock,
  plainTextFromMarkdown,
  readablePreview,
  showReversingMarks,
  showReversingMarksIn,
} from "@secondfire/core";
import type { HomeJob, OtherRequest } from "@secondfire/core/secondfire-home";
import { jobRequest } from "@secondfire/core/secondfire-home";
import { activityPreview } from "../activity.js";
import { freefallPreview } from "../secondfire-freefall-actions.js";
import { pilotSendSummary } from "./pilot-send.js";
import { isPilotTurn, pilotTurnCard } from "./pilot-turn.js";

type Block<TKind extends MessageBlock["kind"]> = Extract<MessageBlock, { kind: TKind }>;

/** What a request asks. The server names a draft only by its app, so those get words here. */
export function cardTitle(card: DashboardCardItem): string {
  return showReversingMarks(plainCardTitle(card)); // SECONDFIRE: reversing-marks
}

function plainCardTitle({ block, title }: DashboardCardItem): string {
  switch (block.kind) {
    case "app_connect":
    case "mcp_approval": {
      const { name } = block;
      return t({ message: `Connect ${name}`, context: "a request on Home" });
    }
    case "choice":
      return choiceQuestion(block);
    case "ask":
      return askTitle(block);
    default:
      return plainTextFromMarkdown(title);
  }
}

function askTitle(block: Block<"ask">): string {
  const draft = block.outgoingDraft?.values;
  if (draft?.kind === "post") return draft.replyTo ? t`Publish the reply` : t`Publish the post`;
  if (draft?.kind === "message") return t`Send the message to ${ph({ to: draft.to })}`;
  const email = emailOf(block);
  if (email) return t`Send the email to ${ph({ to: email.receivers })}`;
  if (block.instructionUpdate) return t`Update instructions?`;
  if (isPilotTurn(block)) return pilotTurnCard(block).card.text;
  return plainTextFromMarkdown(pilotSendSummary(block)?.title ?? freefallPreview(block).text);
}

/** An email that waits for a yes, with everyone it would reach, copies too. */
function emailOf({ outgoingDraft, emailEnvelope, detail = "" }: Block<"ask">) {
  const draft = outgoingDraft?.values;
  if (draft?.kind === "email") {
    const { to, cc, bcc, subject, body } = draft;
    return { receivers: [to, cc, bcc].filter(Boolean).join(", "), subject, body };
  }
  if (!emailEnvelope) return null;
  // One held for who receives it carries its subject on the first line, then its text.
  const [subject = "", ...body] = detail.split("\n");
  const receivers = [...emailEnvelope.to, ...emailEnvelope.cc].join(", ");
  return { receivers, subject, body: body.join("\n") };
}

/** What a card is about, beside its question: what would leave, or what it would cost. */
export type CardSubject = {
  kind: "email" | "message" | "post" | "payment" | "note";
  /** On one line. */
  title: string;
  /** Who receives it, or what is paid for. */
  detail: string;
  /** All of it, for a page with room to read it. Empty when the title already is. */
  text: string;
};

const note = (title = ""): CardSubject | null =>
  title ? { kind: "note", title, detail: "", text: "" } : null;

/** Null when the question already says everything the card knows. */
export function cardSubject(block: MessageBlock): CardSubject | null {
  return showReversingMarksIn(plainCardSubject(block)); // SECONDFIRE: reversing-marks
}

function plainCardSubject(block: MessageBlock): CardSubject | null {
  switch (block.kind) {
    case "ask":
      return askSubject(block);
    case "choice":
      return note(block.subtitle);
    case "app_connect":
      return note(block.description);
    default:
      return null;
  }
}

function askSubject(block: Block<"ask">): CardSubject | null {
  const email = emailOf(block);
  if (email)
    return {
      kind: "email",
      title: email.subject.trim() || plainTextFromMarkdown(email.body),
      detail: email.receivers,
      text: email.body.trim(),
    };
  const draft = block.outgoingDraft?.values;
  if (draft && draft.kind !== "email")
    return {
      kind: draft.kind,
      title: plainTextFromMarkdown(draft.body),
      detail: draft.kind === "message" ? draft.to : "",
      text: draft.body.trim(),
    };
  if (block.receipt?.amount)
    return {
      kind: "payment",
      title: block.receipt.amount,
      detail: block.receipt.items.map((item) => item.name).join(", "),
      text: "",
    };
  const send = pilotSendSummary(block);
  if (send) return note(inOneLine([send.place[0], ...[...send.rows, ...send.texts].map(valueIn)]));
  // A command or a file is read whole on its card, never cut to one line here.
  if (block.detailFormat === "code" || !block.detail) return null;
  // The product writes one fact a line, a bot writes sentences.
  if (isQuestionAskBlock(block)) return note(plainTextFromMarkdown(block.detail));
  return note(inOneLine(freefallPreview(block).detail?.split("\n") ?? []));
}

const valueIn = ({ value }: { value: string }) => value;
const inOneLine = (facts: readonly (string | undefined)[]) =>
  facts
    .map((fact) => plainTextFromMarkdown(fact ?? ""))
    .filter(Boolean)
    .join(" · ");

/** What a request asks, for a page that lists below who receives it. */
export function cardAction(card: DashboardCardItem): string {
  switch (cardSubject(card.block)?.kind) {
    case "email":
      return t`Send the email`;
    case "message":
      return t`Send the message`;
    default:
      return cardTitle(card);
  }
}

/** What waits, on the line of the day: an email goes by its subject. */
export function cardInDay(card: DashboardCardItem): string {
  const subject = cardSubject(card.block);
  return subject?.kind === "email" && subject.title ? subject.title : cardTitle(card);
}

/** The product writes this one in English, whatever language the person reads. */
const FOCUS_QUESTION = "What do you want me on first?";

const choiceQuestion = ({ question }: Block<"choice">) =>
  question === FOCUS_QUESTION ? t`What do you want me on first?` : plainTextFromMarkdown(question);

function choiceOption({ question }: Block<"choice">, { id, label }: { id: string; label: string }) {
  if (question !== FOCUS_QUESTION) return label;
  switch (id) {
    case "day":
      return t`Day-to-day work`;
    case "inbox":
      return t`Inbox & email`;
    case "research":
      return t`Research & writing`;
    case "everything":
      return t`A bit of everything`;
    default:
      return label;
  }
}

/** The first jobs a new bot proposes with its opening question. */
export function openingOffers({ block }: DashboardCardItem): string[] {
  if (block.kind === "choice") return block.options.map((option) => choiceOption(block, option));
  if (block.kind !== "ask") return [];
  // This one opens a page of its own, so it is not something to write to the bot.
  return (block.actions ?? [])
    .filter(({ id }) => id !== AGENT_IMPORT_ASK_ACTION_ID)
    .map(({ label }) => label);
}

/** What a job is about: its automation, or what it was asked. */
export function jobTitle({ run, routine, lastWords }: HomeJob): string {
  if (routine) return routine.name;
  // The browser it uses is a matter for its chat.
  if (run.agentMessage) return activityPreview({ ...run, browserEgressRoute: undefined });
  const request = jobRequest(run);
  switch (request.kind) {
    case "words":
      return request.text;
    case "connected":
      return t`Go on with ${ph({ app: request.app })}`;
    case "opening":
      return t`First conversation`;
    case "call":
      return t`After a call`;
    case "own":
      return t`A job that started by itself`;
    case "other":
      return lastWords || t`A job in the chat`;
  }
}

/** What a finished job left in its chat: the answer, when there is one. */
export const jobResult = (job: HomeJob): string => job.lastWords || jobTitle(job);

export function otherRequestPreview(link: OtherRequest, botName?: string) {
  const name = link.kind === "card" && link.title;
  const text =
    link.kind === "screen"
      ? t`Needs you at its computer`
      : name
        ? link.connect
          ? t({ message: `Connect ${name}`, context: "a request on Home" })
          : name
        : t`Review the request`;
  const source = showReversingMarks(link.spaceName);
  const preview = readablePreview(
    { title: text, body: "" },
    (link.kind === "card" && link.marked) || hasReversingMarks([link.spaceName, text, botName]),
  );
  return { preview, source };
}
