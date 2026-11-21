import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id } from "./ids.js";

/**
 * Koala fork, Johnny revisore (21/11/2026), experimental: «Johnny legge le chat per trovare
 * errori». The space switch lives in Settings → Labs: every member reads it (each chat shows a
 * line while it is on), only the owner and the company administrators change it. Off by default.
 * `available` is false where the installation has no Johnny who could read.
 */
export const KoalaJohnnyReviewCheckSourceSchema = z.enum(["button", "mention", "daily", "script"]);

export const KoalaJohnnyReviewSettingSchema = z.object({
  available: z.boolean(),
  enabled: z.boolean(),
  /** Owner or company administrator: may change it, and ask Johnny for a check now. */
  canManage: z.boolean(),
  /** The space's last check: in progress, done or failed (a check the bridge never finished). */
  lastCheck: z
    .object({
      status: z.enum(["running", "done", "failed"]),
      at: z.string(),
      source: KoalaJohnnyReviewCheckSourceSchema,
    })
    .nullable()
    .optional(),
  /** When a check may be asked again, while the 15 minutes since the last one run. */
  nextCheckAt: z.string().nullable().optional(),
});
export type KoalaJohnnyReviewSettingDto = z.infer<typeof KoalaJohnnyReviewSettingSchema>;

/** At most one check asked now every this many minutes per space. */
export const KOALA_JOHNNY_CHECK_EVERY_MINUTES = 15;

export const koalaJohnnyReviewContract = {
  get: oc.output(KoalaJohnnyReviewSettingSchema),
  set: oc.input(z.object({ enabled: z.boolean() })).output(KoalaJohnnyReviewSettingSchema),
  /** «Fai controllare adesso a Johnny»: owner and administrators, with the switch on. */
  check: oc.output(KoalaJohnnyReviewSettingSchema),
};

/** A check asked now, as the bridge receives it on the stream it follows for cases. */
export const KoalaJohnnyReviewRequestSchema = z.object({
  id: z.string(),
  source: KoalaJohnnyReviewCheckSourceSchema,
  requestedAt: z.string(),
});

/** The daily report covers at most this many hours back (24 by default). */
export const KOALA_JOHNNY_REVIEW_HOURS_MAX = 72;
/** A full read of a chat gives at most this many messages. */
export const KOALA_JOHNNY_READ_MAX = 200;

export const KoalaJohnnyReviewTurnSchema = z.object({
  /** The report row: handed back once delivered, so no later report repeats the turn. */
  id: z.string(),
  turnKey: z.string(),
  runId: z.string().nullable(),
  at: z.string(),
  signals: z.array(z.string()),
  lines: z.array(z.string()),
});

export const KoalaJohnnyReviewChatSchema = z.object({
  threadId: Id,
  label: z.string(),
  chatLink: z.string().nullable(),
  summary: z.string(),
  turns: z.array(KoalaJohnnyReviewTurnSchema),
  /** Turns with signals beyond those shown. */
  moreTurns: z.number().int().nonnegative(),
});

export const KoalaJohnnyReviewReportSchema = z.object({
  /** The check this report belongs to: confirmed (or failed) with reviewDelivered. */
  checkId: z.string(),
  from: z.string(),
  to: z.string(),
  chats: z.array(KoalaJohnnyReviewChatSchema),
  /** Every report row to confirm with reviewDelivered once the direction has the report. */
  ids: z.array(z.string()),
  /** The report as the direction reads it: short lines, chat by chat. */
  lines: z.array(z.string()),
});
export type KoalaJohnnyReviewReport = z.infer<typeof KoalaJohnnyReviewReportSchema>;

export const KoalaJohnnyChatReadSchema = z.object({
  chat: z.object({
    threadId: Id,
    kind: z.enum(["primary", "personal", "group"]),
    label: z.string(),
    chatLink: z.string().nullable(),
  }),
  messages: z.array(
    z.object({
      seq: z.number().int(),
      at: z.string(),
      role: z.string(),
      who: z.string(),
      text: z.string(),
      runId: z.string().nullable(),
      runStatus: z.string().nullable(),
      runError: z.string().nullable(),
      steps: z.array(z.string()),
    }),
  ),
});
export type KoalaJohnnyChatRead = z.infer<typeof KoalaJohnnyChatReadSchema>;

/** Johnny's reviewer procedures, joined to the koalaJohnny contract. */
export const koalaJohnnyReviewerContract = {
  /** The daily report: the turns of the last hours with a sign of a problem, chat by chat. */
  reviewDay: oc
    .input(
      z
        .object({
          hours: z.number().int().min(1).max(KOALA_JOHNNY_REVIEW_HOURS_MAX).optional(),
          /** A check asked now, as the stream announced it. */
          checkId: z.string().min(1).max(64).optional(),
          /** Without a checkId: the daily check (default) or the direction's own. */
          source: z.enum(["daily", "script"]).optional(),
        })
        .optional(),
    )
    .output(KoalaJohnnyReviewReportSchema),
  /**
   * The direction has the report: its turns are not reported again and the check is done. With
   * failed, the bridge could not hand it over: the check failed and its turns stay to report.
   */
  reviewDelivered: oc
    .input(
      z.object({
        ids: z.array(z.string().min(1).max(64)).max(1_000),
        checkId: z.string().min(1).max(64).optional(),
        failed: z.boolean().optional(),
      }),
    )
    .output(z.object({ ok: z.literal(true), marked: z.number().int().nonnegative() })),
  /** The last messages of one chat, with each turn's steps and errors, in read only. */
  readChat: oc
    .input(
      z.object({ chatId: Id, last: z.number().int().min(1).max(KOALA_JOHNNY_READ_MAX).optional() }),
    )
    .output(KoalaJohnnyChatReadSchema),
};
