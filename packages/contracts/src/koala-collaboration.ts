import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id, IsoDate } from "./ids.js";

/**
 * Koala fork, memoria fase 5: the collaboration screens. Approval requests waiting for this
 * person, proposed procedures with their versions, proposed lessons, important outcomes to
 * approve, and the event log for the owner and the administrators. Who may see or decide is
 * decided by the database; these calls only carry it.
 */
export const KoalaApprovalChannelSchema = z.enum([
  "chat",
  "app",
  "email",
  "whatsapp",
  "telegram",
  "slack",
  "sms",
  "voice",
]);
const PendingId = z.string().regex(/^kp_[0-9a-f]{32}$/);

export const KoalaAgentSchema = z.object({
  id: Id,
  name: z.string(),
  color: z.string(),
  koalaAppearance: z.unknown().nullable(),
});
export type KoalaAgentDto = z.infer<typeof KoalaAgentSchema>;

export const KoalaPendingRequestSchema = z.object({
  id: PendingId,
  runId: Id,
  threadId: Id,
  /** The tool, as a code: shown only in the details. */
  kind: z.string(),
  /** The short code to answer from email or WhatsApp, «sì 4KX9P2». */
  code: z
    .string()
    .regex(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/)
    .nullable(),
  /** The card's own title, as the chat shows it. */
  title: z.string(),
  agent: KoalaAgentSchema.nullable(),
  createdAt: IsoDate,
  expiresAt: IsoDate.nullable(),
});
export type KoalaPendingRequestDto = z.infer<typeof KoalaPendingRequestSchema>;

export const KoalaApprovalSchema = z.object({
  id: Id,
  subjectKind: z.enum([
    "action",
    "procedure_version",
    "lesson",
    "practice_fact",
    "client_document",
  ]),
  subjectId: z.string(),
  subjectVersion: z.string(),
  decision: z.enum(["approved", "denied"]),
  approverName: z.string(),
  channel: KoalaApprovalChannelSchema,
  decidedAt: IsoDate,
  state: z.enum(["valid", "used", "revoked"]),
});
export type KoalaApprovalDto = z.infer<typeof KoalaApprovalSchema>;

export const KoalaPendingAnswerResultSchema = z.enum([
  "answered",
  "not_found",
  "not_allowed",
  "expired",
  "revoked",
  "bad_channel",
]);

export const koalaApprovalsContract = {
  /** The requests waiting for this person's answer. */
  pending: oc
    .input(z.object({}))
    .output(z.object({ requests: z.array(KoalaPendingRequestSchema) })),
  /** Answers one from the app; the run resumes where it paused. */
  answer: oc
    .input(z.object({ pendingId: PendingId, decision: z.enum(["allow", "deny"]) }))
    .output(z.object({ result: KoalaPendingAnswerResultSchema })),
  /** The named decisions this person may read, newest first. */
  recent: oc
    .input(z.object({ limit: z.number().int().min(1).max(200).optional() }))
    .output(z.object({ approvals: z.array(KoalaApprovalSchema) })),
  revoke: oc
    .input(z.object({ approvalId: Id, reason: z.string().max(500).optional() }))
    .output(z.object({ state: z.enum(["valid", "used", "revoked"]) })),
};

export const KoalaProcedureVersionSchema = z.object({
  id: Id,
  skillId: Id.nullable(),
  lineageId: Id,
  version: z.number().int(),
  name: z.string(),
  description: z.string(),
  files: z.record(z.string(), z.string()).nullable().optional(),
  /** Shared history from before attachment snapshots can be read but cannot be restored. */
  attachmentsUnrecorded: z.boolean().optional(),
  content: z.string(),
  change: z.enum(["baseline", "create", "update", "restore", "delete"]),
  status: z.enum(["proposed", "active", "superseded", "rejected", "retired"]),
  origin: z.enum(["person", "agent", "system"]),
  byName: z.string().nullable(),
  approverName: z.string().nullable(),
  approvalChannel: KoalaApprovalChannelSchema.nullable(),
  approvedAtInstallation: z.boolean(),
  decidedAt: IsoDate.nullable(),
  createdAt: IsoDate,
});
export type KoalaProcedureVersionDto = z.infer<typeof KoalaProcedureVersionSchema>;

export const koalaProceduresContract = {
  /** The proposals waiting for the owner or an administrator, each with the version it changes. */
  proposals: oc.input(z.object({})).output(
    z.object({
      canDecide: z.boolean(),
      proposals: z.array(
        z.object({
          canDecide: z.boolean(),
          proposal: KoalaProcedureVersionSchema,
          active: KoalaProcedureVersionSchema.nullable(),
        }),
      ),
    }),
  ),
  /** Who changed what: every version of one procedure, newest first. */
  versions: oc
    .input(z.object({ lineageId: Id }))
    .output(z.object({ versions: z.array(KoalaProcedureVersionSchema) })),
  decide: oc
    .input(z.object({ versionId: Id, approve: z.boolean() }))
    .output(z.object({ status: z.string() })),
  /** «Torna alla versione»: a new version with that text, approved by name. */
  restore: oc.input(z.object({ versionId: Id })).output(z.object({ status: z.string() })),
};

export const KoalaLessonSchema = z.object({
  id: Id,
  practiceId: Id.nullable(),
  content: z.string(),
  origin: z.enum(["person", "agent"]),
  scope: z.enum(["common", "practice"]),
  status: z.enum(["proposed", "active", "rejected", "revoked"]),
  privacy: z.enum(["unchecked", "clean", "client_data"]),
  privacyReasons: z.array(z.string()),
  examPassed: z.boolean().nullable(),
  examReason: z.string().nullable(),
  fromCheck: z.boolean(),
  createdAt: IsoDate,
});
export type KoalaLessonDto = z.infer<typeof KoalaLessonSchema>;

export const koalaLessonsContract = {
  list: oc.input(z.object({})).output(z.object({ lessons: z.array(KoalaLessonSchema) })),
  /** Confirms by name; one for everyone becomes active only after a clean check and the exam. */
  confirm: oc
    .input(z.object({ lessonId: Id }))
    .output(z.object({ status: z.enum(["active", "proposed"]), reasons: z.array(z.string()) })),
  reject: oc.input(z.object({ lessonId: Id })).output(z.object({ ok: z.literal(true) })),
};

export const KoalaOutcomeSchema = z.object({
  id: Id,
  practiceId: Id,
  practiceTitle: z.string().nullable(),
  kind: z.enum(["client_document", "practice_email"]),
  documentName: z.string().nullable(),
  status: z.enum(["proposed", "approved", "rejected", "delivered"]),
  agent: KoalaAgentSchema.nullable(),
  createdAt: IsoDate,
  decidedAt: IsoDate.nullable(),
  deliveredAt: IsoDate.nullable(),
});
export type KoalaOutcomeDto = z.infer<typeof KoalaOutcomeSchema>;

export const koalaOutcomesContract = {
  list: oc.input(z.object({})).output(z.object({ outcomes: z.array(KoalaOutcomeSchema) })),
  decide: oc
    .input(z.object({ outcomeId: Id, approve: z.boolean() }))
    .output(z.object({ outcome: KoalaOutcomeSchema })),
};

export const KoalaWorkEventSchema = z.object({
  id: Id,
  at: IsoDate,
  category: z.enum(["job", "approval", "outcome", "loop", "exam"]),
  event: z.string(),
  subjectKind: z.string(),
  subjectId: z.string(),
  actorName: z.string().nullable(),
  actorKind: z.enum(["person", "agent", "system"]),
  channel: z.string().nullable(),
  detail: z.string().nullable(),
  metrics: z.record(z.string(), z.union([z.number(), z.boolean()])),
});
export type KoalaWorkEventDto = z.infer<typeof KoalaWorkEventSchema>;

export const koalaWorkEventsContract = {
  /** For the owner and the administrators: `allowed` is false for anyone else, with no rows. */
  list: oc
    .input(
      z.object({
        category: z.enum(["job", "approval", "outcome", "loop", "exam"]).optional(),
        limit: z.number().int().min(1).max(500).optional(),
      }),
    )
    .output(z.object({ allowed: z.boolean(), events: z.array(KoalaWorkEventSchema) })),
};
