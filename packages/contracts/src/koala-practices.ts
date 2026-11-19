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
export const KoalaPracticeSchema = z.object({
  id: Id,
  clientId: Id,
  clientName: z.string(),
  title: z.string(),
  status: z.enum(["open", "archived"]),
  createdAt: IsoDate,
  archivedAt: IsoDate.nullable(),
  /** The person may assign people, invite guests or consultants, and archive. */
  canManage: z.boolean(),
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

export const practicesContract = {
  list: oc
    .input(z.object({ includeArchived: z.boolean().optional() }))
    .output(z.object({ practices: z.array(KoalaPracticeSchema).max(500) })),
  create: oc
    .input(
      z
        .object({ title: Name, clientId: Id.optional(), clientName: Name.optional() })
        .refine((value) => Boolean(value.clientId) !== Boolean(value.clientName), {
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
};
