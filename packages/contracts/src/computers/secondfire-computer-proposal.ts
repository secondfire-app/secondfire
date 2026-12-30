import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id } from "../ids.js";
import { FreefallProposalSchema, FreefallTargetSchema } from "./secondfire-engine.js";

export const SecondfireFreefallActionKindSchema = z.enum([
  "shell",
  "write_file",
  "computer_act",
  "open_path",
  "launch_app",
  "browser_navigate",
  "browser_act",
  "render_plot",
]);
export type SecondfireFreefallActionKind = z.infer<typeof SecondfireFreefallActionKindSchema>;

const ComputerProposalAnswerSchema = z.enum(["allow", "always", "ten_minutes", "deny"]);
export type ComputerProposalAnswer = z.infer<typeof ComputerProposalAnswerSchema>;

/** Pending bot computer action awaiting explicit Confirm, Always allow, or Stop in Freefall mode. */
export const ComputerProposalSchema = z.object({
  approvalEffectId: Id,
  runId: Id,
  threadId: Id,
  messageId: Id,
  text: z.string(),
  detail: z.string().optional(),
  detailFormat: z.enum(["text", "code"]).optional(),
  site: z.string().optional(),
  temporaryTarget: z.string().optional(),
  allowAlways: z.boolean().optional(),
  loginUsername: z.string().optional(), // SECONDFIRE: freefall-engine
  engineExpiresAt: z.number().int().positive().optional(),
});
export type ComputerProposal = z.infer<typeof ComputerProposalSchema>;

export const FreefallStatusSchema = z.object({
  effectId: Id,
  state: z.enum(["checking", "verified", "stopped", "expired", "uncertain"]),
  company: FreefallTargetSchema.shape.company,
  record: FreefallProposalSchema.shape.record,
});

const SecondfireFreefallAllowRuleSchema = z.object({
  botId: Id,
  botName: z.string(),
  site: z.string().optional(),
  actionKind: SecondfireFreefallActionKindSchema,
  grantId: Id.optional(),
  browserWork: z.string().optional(), // SECONDFIRE: browser-work
  /** Signing in with a saved login, instead of the action `actionKind` names. */
  login: z.literal(true).optional(),
  expiresAt: z.string().optional(),
  createdAt: z.string(),
});
export type SecondfireFreefallAllowRule = z.infer<typeof SecondfireFreefallAllowRuleSchema>;

export const secondfireFreefallRulesRpc = {
  list: oc
    .input(
      z
        .object({
          botId: Id.optional(),
          includeTemporary: z.boolean().optional(),
          includeBrowserWork: z.boolean().optional(),
        })
        .optional(),
    )
    .output(z.array(SecondfireFreefallAllowRuleSchema)),
  remove: oc
    .input(
      z.object({
        botId: Id,
        actionKind: SecondfireFreefallActionKindSchema,
        grantId: Id.optional(),
        site: z.string().optional(),
      }),
    )
    .output(z.object({ ok: z.literal(true) })),
};
