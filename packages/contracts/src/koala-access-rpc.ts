import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id, IsoDate } from "./ids.js";
import {
  KoalaAccessBoundariesSchema,
  KoalaAccessLevelSchema,
  KoalaCompanyRoleSchema,
  KoalaEffectiveAccessSchema,
  KoalaPrivateChatPolicySchema,
} from "./koala-access.js";

const Name = z.string().trim().min(1).max(100);
const KoalaGuestAppointmentNoticeSchema = z.object({
  id: Id,
  person: z.string(),
  role: z.enum(["companyAdmin", "teamLeader"]),
  team: z.string().nullable(),
  office: z.string().nullable(),
});
export type KoalaGuestAppointmentNotice = z.infer<typeof KoalaGuestAppointmentNoticeSchema>;
export function guestAppointmentNoticeText(notice: KoalaGuestAppointmentNotice) {
  const role =
    notice.role === "companyAdmin"
      ? "amministratore"
      : notice.team
        ? `capoteam di «${notice.team}»`
        : "capoteam";
  const place = notice.office ? ` nell’ufficio «${notice.office}»` : "";
  return `L’incarico di ${role} di ${notice.person}${place} è stato disattivato perché la persona è ospite. Dopo l’accettazione dell’invito aziendale puoi nominarla di nuovo.`;
}
const Ok = z.object({ ok: z.literal(true) });
export const KoalaAccessMeSchema = z.object({
  role: KoalaCompanyRoleSchema,
  shared: z.boolean(),
  ledTeamIds: z.array(Id),
  canManageAgents: z.boolean(),
  canManageTeams: z.boolean(),
  canAppointCompanyAdmins: z.boolean(),
  canManagePrivacy: z.boolean(),
});
export type KoalaAccessMe = z.infer<typeof KoalaAccessMeSchema>;
export const KoalaAccessTeamSchema = z.object({
  id: Id,
  name: z.string(),
  leaderUserId: Id.nullable(),
  memberIds: z.array(Id),
});
export type KoalaAccessTeam = z.infer<typeof KoalaAccessTeamSchema>;
export const KoalaAccessTeamAgentSchema = z.object({
  id: Id,
  name: z.string(),
  source: z.enum(["team", "everyone"]),
  level: z.enum(["limited", "full"]),
});
export type KoalaAccessTeamAgent = z.infer<typeof KoalaAccessTeamAgentSchema>;
export const KoalaAccessPersonSchema = z.object({
  userId: Id,
  name: z.string(),
  email: z.string(),
  role: KoalaCompanyRoleSchema,
  teamIds: z.array(Id),
  ledTeamIds: z.array(Id),
});
export type KoalaAccessPerson = z.infer<typeof KoalaAccessPersonSchema>;
export const KoalaAccessBoundarySchema = z.object({
  id: Id,
  name: z.string(),
  boundaries: KoalaAccessBoundariesSchema,
  uses: z.number().int().nonnegative(),
});
export type KoalaAccessBoundary = z.infer<typeof KoalaAccessBoundarySchema>;
export const KoalaAccessHistorySchema = z.object({
  id: Id,
  policy: KoalaPrivateChatPolicySchema,
  changedByUserId: Id.nullable(),
  changedByName: z.string(),
  createdAt: IsoDate,
});
export const KoalaAccessPrivacySchema = z.object({
  policy: KoalaPrivateChatPolicySchema,
  history: z.array(KoalaAccessHistorySchema),
});
export const KoalaAccessCompanySchema = z.object({
  me: KoalaAccessMeSchema,
  people: z.array(KoalaAccessPersonSchema),
  teams: z.array(KoalaAccessTeamSchema),
  boundaries: z.array(KoalaAccessBoundarySchema),
  privacy: KoalaAccessPrivacySchema,
});
export type KoalaAccessCompany = z.infer<typeof KoalaAccessCompanySchema>;
export const KoalaAccessGrantSchema = z.object({
  id: Id,
  recipient: z.enum(["everyone", "team", "user"]),
  teamId: Id.nullable(),
  userId: Id.nullable(),
  level: KoalaAccessLevelSchema,
  boundaryId: Id.nullable(),
  ownBoundaries: KoalaAccessBoundariesSchema.nullable(),
  decidedByUserId: Id.nullable(),
  decidedByName: z.string(),
});
export type KoalaAccessGrant = z.infer<typeof KoalaAccessGrantSchema>;
export const KoalaAccessAgentSchema = z.object({
  access: KoalaEffectiveAccessSchema,
  canManage: z.boolean(),
  grants: z.array(KoalaAccessGrantSchema),
});
export type KoalaAccessAgent = z.infer<typeof KoalaAccessAgentSchema>;
export const KoalaAccessGrantInputSchema = z
  .strictObject({
    botId: Id,
    recipient: z.enum(["everyone", "team", "user"]),
    teamId: Id.optional(),
    userId: Id.optional(),
    level: KoalaAccessLevelSchema,
    boundaryId: Id.optional(),
    ownBoundaries: KoalaAccessBoundariesSchema.optional(),
  })
  .superRefine((value, ctx) => {
    const targetValid =
      value.recipient === "everyone"
        ? !value.teamId && !value.userId
        : value.recipient === "team"
          ? Boolean(value.teamId) && !value.userId
          : Boolean(value.userId) && !value.teamId;
    if (!targetValid) ctx.addIssue({ code: "custom", message: "Choose exactly one recipient" });
    if (
      value.level === "limited"
        ? Boolean(value.boundaryId) === Boolean(value.ownBoundaries)
        : Boolean(value.boundaryId || value.ownBoundaries)
    )
      ctx.addIssue({
        code: "custom",
        message: "Limited access requires exactly one set of boundaries",
      });
  });
export const KoalaAccessBoundarySaveSchema = z.strictObject({
  id: Id.optional(),
  name: Name,
  boundaries: KoalaAccessBoundariesSchema,
  change: z.enum(["everywhere", "copy"]).optional(),
});
export const KoalaAccessPersonRoleSchema = z
  .strictObject({
    userId: Id,
    role: z.enum(["companyAdmin", "teamLeader", "member"]),
    teamIds: z.array(Id).max(100).default([]),
  })
  .refine((value) => value.role !== "teamLeader" || value.teamIds.length > 0, {
    message: "Choose at least one team to lead",
  });
const TeamId = z.object({ teamId: Id });
const TeamPerson = z.object({ teamId: Id, userId: Id });
const resourceKind = z.enum([
  "app",
  "tool",
  "install",
  "skill",
  "model",
  "site",
  "folder",
  "document",
]);
const resourceKey = z.object({ kind: resourceKind, resource: z.string().min(1).max(512) });
const resourceGrant = resourceKey.extend({
  recipient: z.enum(["internal", "person", "team", "agent"]),
  who: Id,
});
const sharedFile = z.object({
  id: Id,
  name: z.string(),
  mimeType: z.string(),
  bytes: z.number().int().nonnegative(),
});
const sharedVersion = z.object({
  revision: z.number().int(),
  body: z.string(),
  editor: z.string(),
  event: z.enum(["shared", "corrected", "withdrawn"]),
  createdAt: IsoDate,
});
const sharedEntry = z.object({
  id: Id,
  teamId: Id.nullable(),
  topic: z.string(),
  kind: z.enum(["extract", "teaching"]),
  body: z.string(),
  revision: z.number().int(),
  updatedAt: IsoDate,
  conflict: z.boolean(),
  current: z.boolean(),
  withdrawn: z.boolean(),
  canEdit: z.boolean(),
  canWithdraw: z.boolean(),
  files: z.array(sharedFile),
  history: z.array(sharedVersion),
});
export const koalaAccessContract = {
  knowledge: oc.output(z.array(sharedEntry)),
  knowledgeShare: oc
    .input(
      z.strictObject({
        messageId: Id,
        skillId: Id.optional(),
        text: z.string().min(1).max(12000),
        topic: z.string().trim().min(1).max(120),
        teamId: Id.nullable(),
        kind: z.enum(["extract", "teaching"]),
        attachmentIds: z.array(Id).max(20),
        confirmed: z.literal(true),
      }),
    )
    .output(z.object({ id: Id, proposed: z.boolean().optional() })),
  knowledgeChange: oc
    .input(
      z.strictObject({
        id: Id,
        revision: z.number().int().positive(),
        text: z.string().trim().min(1).max(12000).optional(),
        withdraw: z.boolean(),
      }),
    )
    .output(Ok),
  knowledgeAttachment: oc
    .input(z.object({ entryId: Id, id: Id }))
    .output(z.object({ name: z.string(), mimeType: z.string(), base64: z.string() })),
  resources: oc.output(
    z.object({
      resources: z.array(resourceKey.extend({ label: z.string() })),
      grants: z.array(resourceGrant),
      bots: z.array(z.object({ id: Id, name: z.string() })),
      profiles: z.array(
        z.object({
          serverId: Id,
          name: z.string(),
          externalProfileId: z.string(),
          externalWorkspaceId: z.string(),
        }),
      ),
    }),
  ),
  resourceChange: oc.input(resourceGrant.extend({ allow: z.boolean() })).output(Ok),
  myPostizProfiles: oc.output(z.array(z.object({ serverId: Id, name: z.string() }))),
  delegations: oc.output(
    z.array(
      z.object({
        id: Id,
        userId: Id,
        action: z.enum(["practice_model", "postiz_connect"]),
        serverId: Id.nullable(),
        grantedAt: IsoDate,
        expiresAt: IsoDate.nullable(),
        revokedAt: IsoDate.nullable(),
      }),
    ),
  ),
  delegationGrant: oc
    .input(
      z
        .strictObject({
          userId: Id,
          action: z.enum(["practice_model", "postiz_connect"]),
          serverId: Id.optional(),
          expiresAt: IsoDate.optional(),
        })
        .refine((value) => (value.action === "postiz_connect") === Boolean(value.serverId), {
          message: "Scegli un solo profilo Postiz per la delega.",
        }),
    )
    .output(z.object({ id: Id })),
  delegationRevoke: oc.input(z.object({ id: Id })).output(Ok),
  me: oc.output(KoalaAccessMeSchema),
  company: oc.output(KoalaAccessCompanySchema),
  agent: oc.input(z.object({ botId: Id })).output(KoalaAccessAgentSchema),
  team: oc.input(TeamId).output(
    z.object({
      team: KoalaAccessTeamSchema,
      agents: z.array(KoalaAccessTeamAgentSchema),
    }),
  ),
  teamSave: oc
    .input(z.strictObject({ teamId: Id.optional(), name: Name }))
    .output(z.object({ id: Id })),
  teamRemove: oc.input(TeamId).output(Ok),
  teamLeader: oc.input(z.object({ teamId: Id, userId: Id.nullable() })).output(Ok),
  teamMember: oc.input(TeamPerson.extend({ present: z.boolean() })).output(Ok),
  removalPreview: oc
    .input(TeamPerson)
    .output(z.object({ agents: z.array(z.object({ id: Id, name: z.string() })) })),
  personRole: oc.input(KoalaAccessPersonRoleSchema).output(Ok),
  boundarySave: oc.input(KoalaAccessBoundarySaveSchema).output(z.object({ id: Id })),
  boundaryRemove: oc.input(z.object({ id: Id })).output(Ok),
  grantSet: oc.input(KoalaAccessGrantInputSchema).output(Ok),
  grantRemove: oc.input(z.object({ id: Id, botId: Id })).output(Ok),
  privacySet: oc.input(z.object({ policy: KoalaPrivateChatPolicySchema })).output(Ok),
  notices: oc.output(z.array(KoalaAccessHistorySchema.extend({ noticeId: Id }))),
  guestAppointmentNotices: oc
    .input(z.strictObject({}))
    .output(z.array(KoalaGuestAppointmentNoticeSchema)),
  guestAppointmentNoticeRead: oc.input(z.strictObject({ noticeId: Id })).output(Ok),
  noticeRead: oc.input(z.object({ noticeId: Id })).output(Ok),
};
