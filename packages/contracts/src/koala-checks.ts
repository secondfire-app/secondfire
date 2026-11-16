import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id, IsoDate } from "./ids.js";

/** Koala fork: a correction kept as an agent rule plus a check a person can rerun by hand. */
export const KOALA_CHECK_SITUATION_MAX_CHARS = 2_000;
export const KOALA_CHECK_RULE_MAX_CHARS = 1_000;
export const KOALA_CHECK_RESPONSE_MAX_CHARS = 8_000;
export const KOALA_CHECK_REASON_MAX_CHARS = 500;
export const KOALA_CHECK_MAX_ACTIVE_PER_AGENT = 30;
export const KOALA_CHECK_RUNS_PER_HOUR = 60;
export const KOALA_CHECK_TRIAL_TIMEOUT_MS = 90_000;
/** `data.reason` of the BAD_REQUEST a new check gets when its agent already has the most. */
export const KOALA_CHECK_LIMIT_REASON = "koala_check_limit";

export const KoalaCheckVerdictSchema = z.enum(["passed", "failed", "error"]);
export type KoalaCheckVerdict = z.infer<typeof KoalaCheckVerdictSchema>;
/** `queued` exists only inside a "run all" series; a single run starts as `running`. */
export const KoalaCheckResultStatusSchema = z.enum(["queued", "running", "done"]);
export type KoalaCheckResultStatus = z.infer<typeof KoalaCheckResultStatusSchema>;
/** Where a check stands right now: waiting in a series, being tried, or idle. */
export const KoalaCheckStateSchema = z.enum(["queued", "running", "idle"]);

export const KoalaCheckPersonSchema = z.object({ userId: Id.nullable(), name: z.string() });

export const KoalaCheckOutcomeSchema = z.object({
  id: Id,
  checkId: Id,
  status: KoalaCheckResultStatusSchema,
  /** Null until the result is done. */
  verdict: KoalaCheckVerdictSchema.nullable(),
  /** One short Italian sentence: the judge's reason, or what went wrong. */
  reason: z.string().nullable(),
  launchedBy: KoalaCheckPersonSchema,
  modelProvider: z.string().nullable(),
  modelId: z.string().nullable(),
  thinkingLevel: z.string().nullable(),
  promptVersion: z.string().nullable(),
  seriesId: Id.nullable(),
  createdAt: IsoDate,
  startedAt: IsoDate.nullable(),
  finishedAt: IsoDate.nullable(),
});
export type KoalaCheckOutcome = z.infer<typeof KoalaCheckOutcomeSchema>;
export const KoalaCheckFullOutcomeSchema = KoalaCheckOutcomeSchema.extend({
  /** What the agent said it would do, cut to KOALA_CHECK_RESPONSE_MAX_CHARS. */
  response: z.string().nullable(),
});
export type KoalaCheckFullOutcome = z.infer<typeof KoalaCheckFullOutcomeSchema>;

export const KoalaCheckSchema = z.object({
  id: Id,
  botId: Id,
  situation: z.string(),
  expectedRule: z.string(),
  sourceMessageId: Id.nullable(),
  createdBy: KoalaCheckPersonSchema,
  createdAt: IsoDate,
  updatedAt: IsoDate,
  state: KoalaCheckStateSchema,
  /** The latest result for the current text, whatever its verdict; null when never tried since. */
  latest: KoalaCheckOutcomeSchema.nullable(),
  /** The latest `passed` or `failed` result for the current text, kept when a later try errors. */
  lastVerdict: KoalaCheckOutcomeSchema.nullable(),
});
export type KoalaCheck = z.infer<typeof KoalaCheckSchema>;

export const KoalaCheckSeriesSchema = z.object({
  id: Id,
  startedBy: KoalaCheckPersonSchema,
  /** Tries in this series that are still counted: done, running and waiting. */
  total: z.number().int().min(0),
  done: z.number().int().min(0),
  runningCheckId: Id.nullable(),
});
export type KoalaCheckSeries = z.infer<typeof KoalaCheckSeriesSchema>;

export const KoalaCheckListSchema = z.object({
  /** Not respected first, then never tried, then respected; newest first inside each group. */
  checks: z.array(KoalaCheckSchema),
  series: KoalaCheckSeriesSchema.nullable(),
  maxActive: z.number().int(),
});
export type KoalaCheckList = z.infer<typeof KoalaCheckListSchema>;

const Situation = z.string().trim().min(1).max(KOALA_CHECK_SITUATION_MAX_CHARS);
const Rule = z.string().trim().min(1).max(KOALA_CHECK_RULE_MAX_CHARS);

export const KoalaCheckCreateInputSchema = z.object({
  botId: Id,
  situation: Situation,
  expectedRule: Rule,
  sourceMessageId: Id.optional(),
});
export const KoalaCheckUpdateInputSchema = z
  .object({
    checkId: Id,
    situation: Situation.optional(),
    expectedRule: Rule.optional(),
  })
  .refine((input) => input.situation !== undefined || input.expectedRule !== undefined, {
    message: "Nothing to change",
  });

const BotInput = z.object({ botId: Id });
const CheckInput = z.object({ checkId: Id });

export const koalaChecksContract = {
  list: oc.input(BotInput).output(KoalaCheckListSchema),
  /** A light read for the agent panel: whether one of its checks is not respected. */
  summary: oc
    .input(BotInput)
    .output(z.object({ total: z.number().int().min(0), failed: z.boolean() })),
  /**
   * What "Correct and remember" starts from for an agent's reply. `situation` is the person's
   * request only when it is certain which one the reply answered, otherwise null.
   */
  draft: oc
    .input(z.object({ messageId: Id }))
    .output(z.object({ botId: Id, situation: z.string().nullable() })),
  create: oc
    .input(KoalaCheckCreateInputSchema)
    .output(z.object({ check: KoalaCheckSchema, ruleSaved: z.boolean() })),
  update: oc.input(KoalaCheckUpdateInputSchema).output(z.object({ check: KoalaCheckSchema })),
  remove: oc.input(CheckInput).output(z.object({ ok: z.literal(true) })),
  /** Starts one try and returns at once; a try already waiting or running is returned instead. */
  run: oc
    .input(CheckInput)
    .output(z.object({ result: KoalaCheckFullOutcomeSchema, started: z.boolean() })),
  /** Queues every active check of the agent, tried one at a time; an open series is returned. */
  runAll: oc
    .input(BotInput)
    .output(z.object({ series: KoalaCheckSeriesSchema.nullable(), started: z.boolean() })),
  /** Lets the running try finish and drops the waiting ones, which keep their earlier result. */
  stopAll: oc.input(BotInput).output(z.object({ dropped: z.number().int().min(0) })),
  /** One check with its latest result and its latest verdict, both with the agent's answer. */
  result: oc.input(CheckInput).output(
    z.object({
      check: KoalaCheckSchema,
      latest: KoalaCheckFullOutcomeSchema.nullable(),
      lastVerdict: KoalaCheckFullOutcomeSchema.nullable(),
    }),
  ),
};
