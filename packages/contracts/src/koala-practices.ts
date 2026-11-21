import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id, IsoDate } from "./ids.js";

/**
 * Koala fork, memoria fase 2: practices (pratiche). A practice belongs to one client of one
 * company. Who sees it is decided by the database barrier, never by these shapes.
 */
export const KOALA_PRACTICE_NAME_MAX_CHARS = 200;
export const KoalaPracticeRoleSchema = z.enum(["member", "guest", "consultant"]);
export type KoalaPracticeRoleName = z.infer<typeof KoalaPracticeRoleSchema>;
const Name = z.string().trim().min(1).max(KOALA_PRACTICE_NAME_MAX_CHARS);

export const KoalaPracticeMemberSchema = z.object({
  userId: Id,
  name: z.string(),
  role: KoalaPracticeRoleSchema,
  addedAt: IsoDate,
});
/** Koala fork, progetti (21/11/2026): a practice is a project; its stage. */
export const KoalaProjectStageSchema = z.enum(["todo", "in_progress", "done"]);
export type KoalaProjectStage = z.infer<typeof KoalaProjectStageSchema>;
/** A day, YYYY-MM-DD. */
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const KoalaPracticeSchema = z.object({
  id: Id,
  /** Koala fork, progetti: the client is optional. */
  clientId: Id.nullable(),
  clientName: z.string().nullable(),
  title: z.string(),
  status: z.enum(["open", "archived"]),
  stage: KoalaProjectStageSchema,
  dueDate: Day.nullable(),
  doneAt: IsoDate.nullable(),
  deletedAt: IsoDate.nullable(),
  /** The project's folder in the space memory, such as `progetti/sito-web`. */
  memoryFolder: z.string(),
  createdAt: IsoDate,
  archivedAt: IsoDate.nullable(),
  /** The person may assign people, invite guests or consultants, and archive. */
  canManage: z.boolean(),
  /** The owner or an administrator: may delete and restore. */
  canDelete: z.boolean(),
  members: z.array(KoalaPracticeMemberSchema),
});
export type KoalaPracticeDto = z.infer<typeof KoalaPracticeSchema>;
export const KoalaPracticeCandidateSchema = z.object({
  userId: Id,
  name: z.string(),
  role: KoalaPracticeRoleSchema,
});
export type KoalaPracticeCandidateDto = z.infer<typeof KoalaPracticeCandidateSchema>;
const PracticeOut = z.object({ practice: KoalaPracticeSchema });

export const KoalaProjectChatSchema = z.object({
  threadId: Id,
  botId: Id.nullable(),
  teamId: Id.nullable(),
  title: z.string(),
  createdAt: IsoDate,
  updatedAt: IsoDate,
  unread: z.boolean(),
});
export type KoalaProjectChatDto = z.infer<typeof KoalaProjectChatSchema>;
export const KoalaProjectAgentSchema = z.object({
  kind: z.enum(["agent", "team"]),
  id: Id,
  name: z.string(),
});
export type KoalaProjectAgentDto = z.infer<typeof KoalaProjectAgentSchema>;
export const KoalaProjectSchema = KoalaPracticeSchema.extend({
  pinned: z.boolean(),
  createdByUserId: Id.nullable(),
  chats: z.array(KoalaProjectChatSchema),
  agents: z.array(KoalaProjectAgentSchema),
  fileCount: z.number().int().nonnegative(),
});
export type KoalaProjectDto = z.infer<typeof KoalaProjectSchema>;
export const KoalaProjectFileSchema = z.object({
  id: Id,
  kind: z.enum(["source", "artifact"]),
  name: z.string(),
  mimeType: z.string(),
  by: z.string(),
  at: IsoDate,
  versionId: Id.nullable(),
  threadId: Id.nullable(),
});
export type KoalaProjectFileDto = z.infer<typeof KoalaProjectFileSchema>;
export const KoalaProjectMemorySchema = z.object({
  folder: z.string(),
  /** Sheets in the folder and the last change, when the space memory is on this installation. */
  sheets: z.number().int().nonnegative().nullable(),
  updatedAt: IsoDate.nullable(),
});
const ProjectOut = z.object({ project: KoalaProjectSchema });
const Project = z.object({ practiceId: Id });
const AgentOrTeam = Project.extend({ botId: Id.optional(), teamId: Id.optional() }).refine(
  (value) => Boolean(value.botId) !== Boolean(value.teamId),
  { message: "Indica un agente oppure un team" },
);

export const practicesContract = {
  list: oc
    .input(z.object({ includeArchived: z.boolean().optional() }))
    .output(z.object({ practices: z.array(KoalaPracticeSchema).max(500) })),
  create: oc
    .input(
      z
        .object({
          title: Name,
          clientId: Id.optional(),
          clientName: Name.optional(),
          stage: KoalaProjectStageSchema.optional(),
          dueDate: Day.nullable().optional(),
        })
        .refine((value) => !(value.clientId && value.clientName), {
          message: "Indica un cliente esistente oppure il nome di un cliente nuovo",
        }),
    )
    .output(PracticeOut),
  candidates: oc
    .input(z.object({ practiceId: Id }))
    .output(z.object({ people: z.array(KoalaPracticeCandidateSchema) })),
  addPerson: oc
    .input(z.object({ practiceId: Id, userId: Id, role: KoalaPracticeRoleSchema }))
    .output(PracticeOut),
  removePerson: oc.input(z.object({ practiceId: Id, userId: Id })).output(PracticeOut),
  setArchived: oc.input(z.object({ practiceId: Id, archived: z.boolean() })).output(PracticeOut),
  bindChat: oc
    .input(z.object({ practiceId: Id, threadId: Id }))
    .output(z.object({ ok: z.literal(true) })),
  /** Koala fork, progetti: the sidebar's projects, «Eliminati di recente» when deleted is set. */
  projects: oc
    .input(z.object({ archived: z.boolean().optional(), deleted: z.boolean().optional() }))
    .output(z.object({ projects: z.array(KoalaProjectSchema).max(500), canCreate: z.boolean() })),
  project: oc.input(Project).output(
    z.object({
      project: KoalaProjectSchema,
      files: z.array(KoalaProjectFileSchema),
      memory: KoalaProjectMemorySchema,
    }),
  ),
  update: oc
    .input(
      Project.extend({
        title: Name.optional(),
        stage: KoalaProjectStageSchema.optional(),
        dueDate: Day.nullable().optional(),
      }),
    )
    .output(ProjectOut),
  setPinned: oc.input(Project.extend({ pinned: z.boolean() })).output(ProjectOut),
  remove: oc
    .input(Project.extend({ confirmName: z.string().max(KOALA_PRACTICE_NAME_MAX_CHARS * 2) }))
    .output(ProjectOut),
  restore: oc.input(Project).output(ProjectOut),
  addAgent: oc.input(AgentOrTeam).output(ProjectOut),
  removeAgent: oc.input(AgentOrTeam).output(ProjectOut),
  /** A new chat inside the project: with an agent, a team, or several agents. */
  createChat: oc
    .input(
      Project.extend({
        botIds: z.array(Id).min(1).max(10).optional(),
        teamId: Id.optional(),
        clientNonce: z.string().min(1).max(200),
      }).refine((value) => Boolean(value.botIds?.length) !== Boolean(value.teamId), {
        message: "Indica gli agenti oppure un team",
      }),
    )
    .output(z.object({ threadId: Id, botId: Id })),
  /** «Sposta in un progetto», or out of projects with practiceId null. */
  moveChat: oc
    .input(z.object({ threadId: Id, practiceId: Id.nullable() }))
    .output(z.object({ practiceId: Id.nullable() })),
};
