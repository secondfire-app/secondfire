import * as z from "zod";
import { Id } from "./ids.js";

/** Koala fork: independent of deployment administration and upstream SpaceRoleSchema. */
export const KoalaCompanyRoleSchema = z.enum(["owner", "companyAdmin", "teamLeader", "member"]);
export type KoalaCompanyRole = z.infer<typeof KoalaCompanyRoleSchema>;
export const KoalaAccessLevelSchema = z.enum(["hidden", "limited", "full"]);
export type KoalaAccessLevel = z.infer<typeof KoalaAccessLevelSchema>;
export const KoalaAccessBoundariesSchema = z
  .object({
    mode: z.enum(["respond", "act"]),
    email: z.boolean(),
    files: z.boolean(),
    computer: z.boolean(),
    instructions: z.boolean(),
    memory: z.boolean(),
    activity: z.boolean(),
  })
  .strict()
  .refine((value) => !value.computer || (value.email && value.files), {
    path: ["computer"],
    message: "Computer access requires permission to send email and modify files",
  });
export type KoalaAccessBoundaries = z.infer<typeof KoalaAccessBoundariesSchema>;
export const KoalaAccessSourceSchema = z.object({
  id: Id,
  recipient: z.enum(["everyone", "team", "user"]),
  teamId: Id.nullable(),
  userId: Id.nullable(),
  level: KoalaAccessLevelSchema,
  boundaryId: Id.nullable(),
  boundaryName: z.string().nullable(),
  decidedByUserId: Id.nullable(),
  decidedByName: z.string(),
});
export const KoalaEffectiveAccessSchema = z.object({
  level: KoalaAccessLevelSchema,
  boundaries: KoalaAccessBoundariesSchema,
  /** All winning team rows, or the one personal/company row. Never a made-up preset name. */
  sources: z.array(KoalaAccessSourceSchema),
  reason: z.enum(["none", "owner", "companyAdmin", "grant"]),
});
export type KoalaEffectiveAccess = z.infer<typeof KoalaEffectiveAccessSchema>;
export const KoalaPrivateChatPolicySchema = z.enum(["nobody", "owner", "owner_and_admins"]);
export type KoalaPrivateChatPolicy = z.infer<typeof KoalaPrivateChatPolicySchema>;

/** No client-side access algorithm: this is only the safe result for a missing row. */
export const KOALA_HIDDEN_ACCESS: KoalaEffectiveAccess = {
  level: "hidden",
  boundaries: {
    mode: "respond",
    email: false,
    files: false,
    computer: false,
    instructions: false,
    memory: false,
    activity: false,
  },
  sources: [],
  reason: "none",
};

export const KOALA_ACCESS_ROW_SECURITY_MODELS = [
  "ChatGroup",
  "ChatGroupMember",
  "CloudAgent",
  "BotEmailAddress",
  "AgentHome",
  "BrowserProfile",
  "ComputerUpdate",
  "ComputerExecutionLease",
  "MessagingChannel",
  "MessagingChannelMember",
  "MessagingLinkCode",
  "Attempt",
  "AgentConnection",
  "koala_company_admins",
  "koala_access_teams",
  "koala_access_team_members",
  "koala_access_boundaries",
  "koala_access_grants",
  "koala_access_privacy_history",
  "koala_access_notices",
  "koala_access_installation",
  "koala_access_memory_folders",
] as const;
