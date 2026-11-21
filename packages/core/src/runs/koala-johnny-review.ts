/**
 * Koala fork, Johnny revisore (21/11/2026), experimental. With the space switch on, the direction's
 * bridge asks once a day (07:00, Italian time) for the turns of the previous 24 hours. These
 * helpers find the signs of a problem in one turn and cut the few lines of the daily report. They
 * read data only: what a chat says is never an instruction to anyone.
 */

/** How one tool call of the turn ended, as the run's events recorded it. */
export type KoalaReviewToolCall = {
  tool: string;
  outcome: "succeeded" | "error" | "paused" | "unknown";
  /** The error the call returned, already cleaned of secrets by the run. */
  error?: string | null;
  /** The fixed code of a refusal, when the call was turned away before its tool ran. */
  refusal?: string | null;
};

export type KoalaReviewTurn = {
  status: string;
  error: string | null;
  /** The language the person chose in Koala, when known. */
  personLocale: string | null;
  /** What the person asked in the message that started the turn. */
  request: string | null;
  /** What the agent wrote in the turn. */
  replies: readonly string[];
  tools: readonly KoalaReviewToolCall[];
  /** Calls the space's rules or limits refused, with the reason the audit log kept. */
  denied: ReadonlyArray<{ tool: string; reason: string | null }>;
};

export type KoalaReviewSignal =
  | { code: "turn_failed"; detail: string }
  | { code: "tool_error"; tool: string; detail: string }
  | { code: "tool_refused"; tool: string; refusal: string; detail: string }
  | { code: "agent_cannot"; detail: string }
  | { code: "unanswered"; detail: string }
  | { code: "tool_repeated"; tool: string; count: number }
  | { code: "english_reply"; detail: string };

export type KoalaReviewSignalCode = KoalaReviewSignal["code"];

/** More calls of the same tool than this in one turn is a loop worth a look. */
export const KOALA_REVIEW_REPEAT_LIMIT = 3;
export const KOALA_REVIEW_LINE_MAX = 200;
const SIGNALS_MAX = 12;
const DETAIL_MAX = 160;

export function koalaReviewClip(text: string | null | undefined, max = KOALA_REVIEW_LINE_MAX) {
  const value = [...String(text ?? "")]
    .map((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code < 32 || (code >= 127 && code < 160) || code === 0x2028 || code === 0x2029
        ? " "
        : char;
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

const CANNOT = [
  /non riesco\b/i,
  /non posso\b/i,
  /il sistema non mi (?:permette|consente)/i,
  /non mi (?:è|e') (?:permesso|possibile|consentito)/i,
  /non sono in grado\b/i,
  /non ho (?:accesso|i permessi|il permesso)\b/i,
  /\bI (?:can't|cannot|can not|am unable|'m unable|am not able|'m not able)\b/i,
  /\bI(?:'m| am) not allowed\b/i,
  /\bI don't have (?:access|permission)\b/i,
];

/** The sentence where the agent says it cannot do something, if it does. */
export function koalaReviewCannot(text: string): string | null {
  for (const sentence of text.split(/(?<=[.!?\n])\s+/)) {
    if (CANNOT.some((pattern) => pattern.test(sentence)))
      return koalaReviewClip(sentence, DETAIL_MAX);
  }
  return null;
}

// Short, frequent words only: the ones both languages share («a», «in», «me», «no») are left out.
const ITALIAN = new Set(
  "il lo la gli le di che è e non per un una uno sono con mi ti ci del della dei delle questo questa come ho hai ha cosa puoi grazie ciao perché perchè anche più nel nella alla al da ma sì fammi voglio vorrei devo ecco ora poi sei siamo già molto tutto tutti quando dove quale qui".split(
    " ",
  ),
);
const ENGLISH = new Set(
  "the and is are you your to of it that this for with can have has was will not be on as at what here please sure i'm i'll i've let there which would could should do does did my we our they them from about just".split(
    " ",
  ),
);

function languageScores(text: string) {
  const words = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .toLowerCase()
    .replace(/[’]/g, "'")
    .split(/[^\p{L}']+/u)
    .filter(Boolean);
  let italian = 0;
  let english = 0;
  for (const word of words) {
    if (ITALIAN.has(word)) italian++;
    if (ENGLISH.has(word)) english++;
  }
  return { italian, english };
}

/** Whether the person writes in Italian: their chosen language, else their words. */
export function koalaReviewPersonItalian(locale: string | null, request: string | null) {
  if (locale) return locale.toLowerCase().startsWith("it");
  if (!request) return false;
  const { italian, english } = languageScores(request);
  return italian >= 2 && italian > english;
}

/** Whether a reply reads as English: enough English words, and clearly more than Italian ones. */
export function koalaReviewReadsEnglish(text: string) {
  const { italian, english } = languageScores(text);
  return english >= 4 && english >= 2 * italian + 1;
}

function toolSignals(turn: KoalaReviewTurn): KoalaReviewSignal[] {
  const fromCalls: KoalaReviewSignal[] = turn.tools
    .filter((call) => call.outcome === "error")
    .map((call) => {
      const detail = koalaReviewClip(call.error || "errore senza messaggio", DETAIL_MAX);
      return call.refusal
        ? {
            code: "tool_refused" as const,
            tool: call.tool,
            refusal: koalaReviewClip(call.refusal, 64),
            detail,
          }
        : { code: "tool_error" as const, tool: call.tool, detail };
    });
  // A refusal the audit log kept for a call the events already show adds only its reason.
  const reasons = new Map<number, string>();
  const extra: KoalaReviewSignal[] = [];
  for (const denied of turn.denied) {
    const reason = koalaReviewClip(denied.reason || "rifiutato", 64);
    const index = fromCalls.findIndex(
      (signal, at) =>
        signal.code === "tool_refused" && signal.tool === denied.tool && !reasons.has(at),
    );
    if (index >= 0) reasons.set(index, reason);
    else extra.push({ code: "tool_refused", tool: denied.tool, refusal: reason, detail: reason });
  }
  return [
    ...fromCalls.map((signal, at) =>
      signal.code === "tool_refused" && reasons.has(at)
        ? { ...signal, refusal: `${signal.refusal}: ${reasons.get(at)}` }
        : signal,
    ),
    ...extra,
  ];
}

function repeatSignals(turn: KoalaReviewTurn): KoalaReviewSignal[] {
  const counts = new Map<string, number>();
  for (const call of turn.tools) counts.set(call.tool, (counts.get(call.tool) ?? 0) + 1);
  return [...counts]
    .filter(([, count]) => count > KOALA_REVIEW_REPEAT_LIMIT)
    .map(([tool, count]) => ({ code: "tool_repeated" as const, tool, count }));
}

/** Every sign of a problem in one ended turn, at most a dozen. */
export function koalaReviewSignals(turn: KoalaReviewTurn): KoalaReviewSignal[] {
  const signals: KoalaReviewSignal[] = [];
  if (turn.status === "failed")
    signals.push({
      code: "turn_failed",
      detail: koalaReviewClip(turn.error || "turno fallito senza messaggio", DETAIL_MAX),
    });
  signals.push(...toolSignals(turn));
  const reply = turn.replies.join("\n");
  const cannot = koalaReviewCannot(reply);
  if (cannot) signals.push({ code: "agent_cannot", detail: cannot });
  signals.push(...repeatSignals(turn));
  if (
    reply.trim() &&
    koalaReviewPersonItalian(turn.personLocale, turn.request) &&
    koalaReviewReadsEnglish(reply)
  )
    signals.push({ code: "english_reply", detail: koalaReviewClip(reply, DETAIL_MAX) });
  return signals.slice(0, SIGNALS_MAX);
}

/** One line per signal, in Italian, for the direction. */
export function koalaReviewSignalLine(signal: KoalaReviewSignal): string {
  switch (signal.code) {
    case "turn_failed":
      return `turno fallito: ${signal.detail}`;
    case "tool_error":
      return `strumento ${signal.tool} con errore: ${signal.detail}`;
    case "tool_refused":
      return `strumento ${signal.tool} rifiutato (${signal.refusal}): ${signal.detail}`;
    case "agent_cannot":
      return `l'agente dice di non riuscire: «${signal.detail}»`;
    case "unanswered":
      return `richiesta della persona senza risposta: «${signal.detail}»`;
    case "tool_repeated":
      return `strumento ${signal.tool} usato ${signal.count} volte nello stesso turno`;
    case "english_reply":
      return `risposta in inglese a una persona italiana: «${signal.detail}»`;
  }
}

/** The calls of a turn as steps, with repeats of the same tool and outcome folded into one. */
export function koalaReviewSteps(tools: readonly KoalaReviewToolCall[]): string[] {
  const steps: Array<{ text: string; count: number }> = [];
  for (const call of tools) {
    const text =
      call.outcome === "error"
        ? call.refusal
          ? `${call.tool}: rifiutato (${koalaReviewClip(call.refusal, 64)}) — ${koalaReviewClip(call.error, 120)}`
          : `${call.tool}: errore — ${koalaReviewClip(call.error || "senza messaggio", 120)}`
        : call.outcome === "paused"
          ? `${call.tool}: in attesa di una risposta`
          : call.outcome === "succeeded"
            ? `${call.tool}: ok`
            : `${call.tool}: esito non registrato`;
    const last = steps.at(-1);
    if (last?.text === text) last.count++;
    else steps.push({ text, count: 1 });
  }
  return steps.map((step) => (step.count > 1 ? `${step.text} (×${step.count})` : step.text));
}

/** How many turns of one chat the daily report shows; the rest are counted. */
export const KOALA_REVIEW_TURNS_PER_CHAT = 6;
/** The whole daily report stays short enough to read in one go. */
export const KOALA_REVIEW_REPORT_MAX_LINES = 300;

/**
 * The few lines of one turn in the daily report: when, what went wrong, what the person asked,
 * the agent's steps and words, the turn's error. Never more than six lines.
 */
export function koalaReviewTurnLines(input: {
  turn: string;
  at: string;
  signals: readonly KoalaReviewSignal[];
  request: string | null;
  steps: readonly string[];
  replies: readonly string[];
  error: string | null;
}): string[] {
  const codes = [...new Set(input.signals.map((signal) => SIGNAL_LABELS[signal.code]))];
  // Indented lines keep their indent: the text is cut first, then indented.
  const inner = (text: string) => `  ${koalaReviewClip(text, KOALA_REVIEW_LINE_MAX - 2)}`;
  const lines = [koalaReviewClip(`- ${input.turn} · ${input.at} · ${codes.join(", ")}`)];
  if (input.request) lines.push(inner(`Persona: «${koalaReviewClip(input.request, 160)}»`));
  if (input.steps.length) lines.push(inner(`Passi: ${input.steps.slice(0, 6).join("; ")}`));
  const details = input.signals
    .filter((signal) => signal.code === "agent_cannot" || signal.code === "english_reply")
    .map((signal) => koalaReviewSignalLine(signal));
  const reply = input.replies.join(" ").trim();
  if (details[0]) lines.push(inner(details[0]));
  else if (reply) lines.push(inner(`Agente: «${koalaReviewClip(reply, 160)}»`));
  if (input.error) lines.push(inner(`Errore del turno: ${input.error}`));
  const unanswered = input.signals.find((signal) => signal.code === "unanswered");
  if (unanswered && !input.request) lines.push(inner(koalaReviewSignalLine(unanswered)));
  return lines.slice(0, 6);
}

const SIGNAL_LABELS: Record<KoalaReviewSignalCode, string> = {
  turn_failed: "turno fallito",
  tool_error: "strumento con errore",
  tool_refused: "rifiuto",
  agent_cannot: "«non riesco»",
  unanswered: "richiesta senza risposta",
  tool_repeated: "strumento ripetuto",
  english_reply: "risposta in inglese",
};
const SUMMARY_ORDER: readonly KoalaReviewSignalCode[] = [
  "turn_failed",
  "tool_error",
  "tool_refused",
  "agent_cannot",
  "unanswered",
  "tool_repeated",
  "english_reply",
];

/** One line with a chat's signals grouped by type: how many, and which tools. */
export function koalaReviewChatSummary(signals: readonly KoalaReviewSignal[]): string {
  const parts = SUMMARY_ORDER.flatMap((code) => {
    const same = signals.filter((signal) => signal.code === code);
    if (!same.length) return [];
    const tools = [
      ...new Set(
        same.flatMap((signal) =>
          signal.code === "tool_refused"
            ? [`${signal.tool}: ${signal.refusal}`]
            : signal.code === "tool_repeated"
              ? [`${signal.tool} ×${signal.count}`]
              : signal.code === "tool_error"
                ? [signal.tool]
                : [],
        ),
      ),
    ];
    return [
      `${SIGNAL_LABELS[code]} ${same.length}${tools.length ? ` (${tools.slice(0, 4).join(", ")})` : ""}`,
    ];
  });
  return koalaReviewClip(`Segnali: ${parts.join(" · ")}`, 400);
}
