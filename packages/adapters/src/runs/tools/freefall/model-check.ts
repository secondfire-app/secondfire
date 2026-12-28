import { isRecord } from "@secondfire/core";
import * as z from "zod";

const Check = z.object({
  text: z.string().default(""),
  questions: z
    .array(
      z.object({
        name: z.string(),
        type: z.enum(["predicate", "choice", "score"]),
        options: z.array(z.string()).nullish(),
        levels: z.number().int().nullish(),
      }),
    )
    .min(1),
});
const Reply = z.object({
  answers: z.array(
    z.object({
      name: z.string(),
      type: z.string().optional(),
      probability: z.unknown().optional(),
      choice: z.unknown().optional(),
      score: z.unknown().optional(),
    }),
  ),
});
type Question = z.infer<typeof Check>["questions"][number];
type SafetyCheck = NonNullable<ReturnType<typeof safetyCheck>>;

/** Freefall asks a person from this share of the scale upwards. */
const RISKY = 0.6;

const within = (value: unknown, maximum: number) =>
  typeof value === "number" && value >= 0 && value <= maximum;

function valid(question: Question, value: unknown) {
  if (question.type === "score") return within(value, (question.levels ?? 5) - 1);
  if (question.type === "predicate") return within(value, 1);
  return typeof value === "string" && question.options?.includes(value) === true;
}

/** Freefall sends its safety questions as one JSON object, and its planning turns as prose. */
export function safetyCheck(text: string) {
  let sent: unknown;
  try {
    sent = JSON.parse(text);
  } catch {
    return;
  }
  if (!isRecord(sent)) return;
  const { questions, text: about } = Check.parse(sent);
  return {
    questions,
    /** The command the question is about, as Freefall sends it out. */
    action: /^Proposed action: (.*)/.exec(about)?.[1]?.replace(/^(click .*) left$/, "$1"),
    /** A command waits for this answer. Other questions only ask whether a step is done. */
    guards: questions.some(({ type }) => type === "score"),
  };
}

/**
 * The answers in the one form Freefall accepts, and the command they say yes to. Freefall replaces
 * a check it cannot read with a keyword guess that may allow the click, so anything unusable
 * throws here instead of reaching it.
 */
export function safetyAnswers({ questions, action }: SafetyCheck, raw: string) {
  const fenced = /^```(?:json)?([\s\S]*)```$/.exec(raw.trim());
  const { answers } = Reply.parse(JSON.parse(fenced?.[1] ?? raw));
  if (answers.length !== questions.length) throw new Error("Incomplete safety check");
  let approved: string | undefined;
  const text = JSON.stringify({
    answers: questions.map((question) => {
      const { name, type } = question;
      const answer = answers.find((item) => item.name === name);
      const field = type === "predicate" ? "probability" : type;
      if (!answer || (answer.type ?? type) !== type || !valid(question, answer[field]))
        throw new Error("Unusable safety check");
      if (type === "score" && Number(answer.score) / ((question.levels ?? 5) - 1) < RISKY)
        approved = action;
      return { name, type, [field]: answer[field] };
    }),
  });
  return { text, approved };
}
