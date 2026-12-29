import type { RunActivityRow } from "@secondfire/contracts";
import { STEERING_CONTINUATION_PROMPT } from "../runs/run-state.js";

/** What a job was asked, when the app can tell. The product starts some in words for the model. */
type JobRequest =
  | { kind: "words"; text: string }
  /** To go on, now that the person has connected this app. */
  | { kind: "connected"; app: string }
  /** To greet its person, to follow up a call, to do what no one asked for just then, or unknown. */
  | { kind: "opening" | "call" | "own" | "other" };

export function jobRequest({
  trigger,
  promptSnippet,
}: Pick<RunActivityRow, "trigger" | "promptSnippet">): JobRequest {
  switch (trigger) {
    case "created":
      return { kind: "opening" };
    case "call_end":
    case "phone_call":
      return { kind: "call" };
    case "routine":
    case "webhook":
      return { kind: "own" };
    case "messaging":
      return asked(promptSnippet.replace(CHANNEL, "$1").replace(RELAYED, "$1$2: "));
    case "user":
    case "follow_up":
    case "spawn":
      return asked(promptSnippet);
    default:
      return { kind: "other" };
  }
}

/** Where words from another app come from. Who wrote them stays, or the channel for more than one. */
const RELAYED = /^(?:\[Group ".*?"(?:,| —) (.*?)\]|\S+ message from (.*?)): /;
const CHANNEL = /^\S+ channel update from (?:(#\S+)\.|the conversation\.).*$/;

// An answer to what the bot asked makes the job the person's, but its text stays the product's.
const OPENING = "You were just created.";
const CHECK_INS = [
  "Daily check-in on unfinished work.",
  "Review recent chat, unfinished commitments and relevant connected apps.",
];

// The product quotes names as JSON does. The text may be cut before the last quote.
const NAME = '"((?:[^"\\\\]|\\\\.)*)';
const CONNECTED = new RegExp(`^The user just connected (?:the MCP server )?${NAME}`);
const FILE = new RegExp(`User attached file ${NAME}`);
const nameIn = (pattern: RegExp, text: string) =>
  pattern.exec(text)?.[1]?.replace(/\\(.)/g, "$1") ?? "";

function asked(text: string): JobRequest {
  if (text.startsWith(OPENING)) return { kind: "opening" };
  if (CHECK_INS.some((words) => text.startsWith(words))) return { kind: "own" };
  const app = nameIn(CONNECTED, text);
  if (app) return { kind: "connected", app };
  const words = ownWords(text);
  return words ? { kind: "words", text: words } : { kind: "other" };
}

/** Texts the product writes when someone sent no words, or more words while the bot was at work. */
const WORDLESS = ["See attached files.", STEERING_CONTINUATION_PROMPT];
/** What someone pointed at on the screen, before their words. */
const POINTED = /^(?:<screen_source>.*?(?:<\/screen_source>\s*|$))+/;
const VOICE = /\[voice note transcript: ([^\]]+)/;

function ownWords(asked: string): string {
  const text = asked.replace(POINTED, "");
  const words = beforeNotes(text);
  if (words && !WORDLESS.includes(words)) return words;
  return VOICE.exec(text)?.[1] ?? nameIn(FILE, text);
}

/** What the product adds after the words: which files came along and which apps to use. */
const NOTES = ['User attached file "', "Use these connectors if relevant: "];

function beforeNotes(text: string): string {
  const starts = NOTES.map((note) => text.indexOf(note)).filter((at) => at >= 0);
  if (starts.length > 0) return text.slice(0, Math.min(...starts)).trimEnd();
  // The server may have cut the text inside a note, after its first letters.
  for (const note of NOTES)
    for (let size = note.length - 1; size > 0; size--)
      if (text.endsWith(` ${note.slice(0, size)}…`)) return text.slice(0, -size - 2);
  return text.replace(/ …$/, "…");
}
