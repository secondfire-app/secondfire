import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id, IsoDate } from "./ids.js";

/**
 * Koala fork, custode della memoria: the switch in Space settings, the register of its runs and
 * the review requests it files in the «Da rivedere» section of the Memoria page.
 */
export const KoalaKeeperRequestKindSchema = z.enum(["contradiction", "stale", "orphan", "rule"]);
export type KoalaKeeperRequestKind = z.infer<typeof KoalaKeeperRequestKindSchema>;
export const KoalaKeeperExitSchema = z.enum(["goal", "budget", "no_progress"]);
export type KoalaKeeperExit = z.infer<typeof KoalaKeeperExitSchema>;

export const KoalaKeeperSourceSchema = z.object({
  path: z.string(),
  revision: z.string().nullable(),
  quote: z.string().nullable(),
});
export type KoalaKeeperSourceDto = z.infer<typeof KoalaKeeperSourceSchema>;

export const KoalaKeeperRequestSchema = z.object({
  id: Id,
  kind: KoalaKeeperRequestKindSchema,
  first: KoalaKeeperSourceSchema,
  second: KoalaKeeperSourceSchema.nullable(),
  question: z.string(),
  botId: Id.nullable(),
  /** The agent of a proposed rule, when this person may see it. */
  botName: z.string().nullable(),
  situation: z.string().nullable(),
  proposedRule: z.string().nullable(),
  createdAt: IsoDate,
});
export type KoalaKeeperRequestDto = z.infer<typeof KoalaKeeperRequestSchema>;

const Count = z.number().int().min(0);
export const KoalaKeeperRunSchema = z.object({
  id: Id,
  kind: z.enum(["nightly", "weekly"]),
  runDate: z.string(),
  status: z.enum(["running", "finished", "failed", "stopped"]),
  exit: KoalaKeeperExitSchema.nullable(),
  reason: z.string().nullable(),
  rounds: Count,
  modelCalls: Count,
  model: z.string().nullable(),
  looked: z.array(z.string()),
  fixed: z.array(z.object({ kind: z.string(), path: z.string(), target: z.string().optional() })),
  asked: z.array(z.object({ kind: KoalaKeeperRequestKindSchema, path: z.string() })),
  broken: z.array(z.object({ path: z.string(), target: z.string() })),
  gatewayDecisions: Count,
  startedAt: IsoDate,
  finishedAt: IsoDate.nullable(),
});
export type KoalaKeeperRunDto = z.infer<typeof KoalaKeeperRunSchema>;

export const KoalaKeeperStatusSchema = z.object({
  /** The memory of sheets is configured for this space: without it there is nothing to keep. */
  available: z.boolean(),
  enabled: z.boolean(),
  /** Owner or company administrator: may turn it on and read the register. */
  canManage: z.boolean(),
  /** The register's last run, for those who may read it. */
  lastRun: KoalaKeeperRunSchema.nullable(),
});
export type KoalaKeeperStatus = z.infer<typeof KoalaKeeperStatusSchema>;

export const koalaMemoryKeeperContract = {
  status: oc.output(KoalaKeeperStatusSchema),
  setEnabled: oc.input(z.object({ enabled: z.boolean() })).output(KoalaKeeperStatusSchema),
  /** A light read for the sidebar: how many questions wait for a person. */
  summary: oc.output(z.object({ open: Count })),
  requests: oc.output(z.object({ requests: z.array(KoalaKeeperRequestSchema) })),
  /**
   * A person's answer: «Fatto» (they fixed it), «Lascia così» (it stays as it is), or, for a
   * proposed rule, «Conferma», which saves it through «Correggi e ricorda».
   */
  resolve: oc
    .input(z.object({ id: Id, answer: z.enum(["done", "kept", "confirmed"]) }))
    .output(z.object({ ok: z.literal(true), checkId: Id.nullable() })),
};
