import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";
import { Id } from "./ids.js";
import {
  KoalaJohnnyReviewRequestSchema,
  koalaJohnnyReviewerContract,
} from "./koala-johnny-review.js";
import { koalaJohnnyStatusWriteContract } from "./koala-johnny-status.js";
import { koalaJohnnyNewsContract } from "./koala-news.js";

/**
 * Koala fork, Johnny (20/11/2026): the support agent of a company. Johnny reads, never writes:
 * five diagnosis tools in read only, and one tool that passes a case to the direction of the
 * project when a person asks for it. Offered only to Johnny, only in a turn of the owner or of an
 * administrator of the company.
 */
export const KOALA_JOHNNY_READ_TOOL_NAMES = [
  "johnny_turn_errors",
  "johnny_gateway_decisions",
  "johnny_computers",
  "johnny_service_health",
  "johnny_turn_log",
] as const;
export const KOALA_JOHNNY_HANDOFF_TOOL = "johnny_pass_to_direction";
export const KOALA_JOHNNY_TOOL_NAMES = [
  ...KOALA_JOHNNY_READ_TOOL_NAMES,
  KOALA_JOHNNY_HANDOFF_TOOL,
] as const;
export type KoalaJohnnyToolName = (typeof KOALA_JOHNNY_TOOL_NAMES)[number];

const johnnyToolNames: ReadonlySet<string> = new Set(KOALA_JOHNNY_TOOL_NAMES);
export function isKoalaJohnnyTool(name: string): name is KoalaJohnnyToolName {
  return johnnyToolNames.has(name);
}

/**
 * Koala fork, Johnny (20/11/2026), third step: every agent knows Johnny and may call him with this
 * tool, for an error it cannot solve, a function that does not work or a problem of the app. Not
 * one of Johnny's own tools: it is offered to every agent.
 */
export const KOALA_JOHNNY_CALL_TOOL = "call_johnny";
export const KOALA_JOHNNY_CALL_LINKS_MAX = 5;

export const KoalaJohnnyCallInputSchema = z.object({
  problem: z.string().trim().min(1).max(600),
  evidence: z.string().trim().max(1_000).optional(),
  links: z.array(z.string().trim().min(1).max(300)).max(KOALA_JOHNNY_CALL_LINKS_MAX).optional(),
});

export const KoalaJohnnyHandoffInputSchema = z.object({
  summary: z.string().trim().min(1).max(600),
  checked: z.string().trim().max(1_500).optional(),
  run_id: z.string().trim().min(1).max(64).optional(),
  error: z.string().trim().max(1_000).optional(),
});

export const KoalaJohnnyCaseSchema = z.object({
  id: Id,
  spaceId: Id,
  kind: z.enum(["handoff", "mention", "agent"]),
  status: z.enum(["open", "closed"]),
  requestedByName: z.string().nullable(),
  /** The agent that called Johnny, for a case of kind "agent". */
  callerName: z.string().nullable().optional(),
  summary: z.string(),
  checked: z.string(),
  turnRunRef: z.string().nullable(),
  turnAt: z.string().nullable(),
  turnError: z.string().nullable(),
  chatLink: z.string().nullable(),
  createdAt: z.string(),
  /** Koala fork, lo stato di Johnny si vede (22/11/2026): when the bridge confirmed the hand-over. */
  deliveredAt: z.string().nullable().optional(),
});
export type KoalaJohnnyCaseView = z.infer<typeof KoalaJohnnyCaseSchema>;

export const koalaJohnnyContract = {
  /** Mark an agent of this company as Johnny. Owner and administrators only. */
  enable: oc.input(z.object({ botId: Id })).output(z.object({ ok: z.literal(true) })),
  /** Open cases of this company, then each new or changed case as it happens. */
  subscribe: oc.input(z.object({}).optional()).output(
    eventIterator(
      z.object({
        // Koala fork, Johnny revisore: «review» is a check of the chats asked now.
        type: z.enum(["case", "heartbeat", "review"]),
        /** On a heartbeat: how often this stream beats, so the bridge knows when it went quiet. */
        everyMs: z.number().int().positive().optional(),
        case: KoalaJohnnyCaseSchema.optional(),
        review: KoalaJohnnyReviewRequestSchema.optional(),
      }),
    ),
  ),
  /**
   * The direction's answer, written in the case's chat by the caller; closes the case. It wakes
   * the chat's agent when a turn can start (woke), otherwise it only stays in the chat.
   * In a group (21/11/2026) it stays quiet, waking nobody, unless an agent opened the case.
   */
  answer: oc
    .input(z.object({ id: Id, text: z.string().trim().min(1).max(4_000) }))
    .output(z.object({ ok: z.literal(true), messageId: Id, woke: z.boolean().optional() })),
  /**
   * Johnny writes in a chat without a case (an agent's main chat, a group or a chat id).
   * Koala fork, avvisi (21/11/2026): quiet leaves only his message, waking no agent; the agents
   * read it in the chat's history on their next turn.
   */
  write: oc
    .input(
      z.object({
        chatId: Id,
        text: z.string().trim().min(1).max(4_000),
        quiet: z.boolean().optional(),
      }),
    )
    .output(z.object({ ok: z.literal(true), messageId: Id, woke: z.boolean() })),
  // Koala fork, Johnny revisore (21/11/2026): Johnny's account reads the chats of a space whose
  // switch is on, in read only (daily report and full read on request).
  ...koalaJohnnyReviewerContract,
  /** Koala fork, bacheca «Novità» (21/11/2026): Johnny writes an entry of the board. */
  ...koalaJohnnyNewsContract,
  // Koala fork, lo stato di Johnny si vede (22/11/2026): hand-over confirmed, the direction's note.
  ...koalaJohnnyStatusWriteContract,
};
