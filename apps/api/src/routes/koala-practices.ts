import { ORPCError } from "@orpc/server";
import type { KoalaPracticeDto } from "@rakazo/contracts";
import type { KoalaPracticeView } from "@rakazo/db";
import {
  addKoalaPracticePerson,
  bindKoalaPracticeWork,
  createKoalaPractice,
  KoalaPracticeError,
  koalaPracticeCandidates,
  listKoalaPractices,
  removeKoalaPracticePerson,
  setKoalaPracticeArchived,
} from "@rakazo/db";
import type { RouterContext } from "./context.js";

/** Koala fork, memoria fase 2: the screen's view of a practice. */
export function koalaPracticeDto(practice: KoalaPracticeView): KoalaPracticeDto {
  return {
    ...practice,
    createdAt: practice.createdAt.toISOString(),
    archivedAt: practice.archivedAt?.toISOString() ?? null,
    members: practice.members.map((member) => ({
      ...member,
      addedAt: member.addedAt.toISOString(),
    })),
  };
}

/** The same answer for a practice that is missing and one the person may not see. */
export async function koalaPracticeCall<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof KoalaPracticeError)) throw error;
    if (error.code === "BAD_REQUEST")
      throw new ORPCError("BAD_REQUEST", { message: error.message });
    throw new ORPCError("NOT_FOUND", { message: "Pratica non trovata" });
  }
}

export function practicesRoutes({ authed, deps }: RouterContext) {
  const scope = (actor: { spaceId: string; userId: string }) => ({
    spaceId: actor.spaceId,
    userId: actor.userId,
  });
  const one = async (work: () => Promise<KoalaPracticeView>) => ({
    practice: koalaPracticeDto(await koalaPracticeCall(work)),
  });
  return {
    practices: {
      list: authed.practices.list.handler(async ({ context, input }) => ({
        practices: (
          await listKoalaPractices(deps.prisma, scope(context.actor), {
            includeArchived: input.includeArchived,
          })
        ).map(koalaPracticeDto),
      })),
      create: authed.practices.create.handler(({ context, input }) =>
        one(() => createKoalaPractice(deps.prisma, scope(context.actor), input)),
      ),
      candidates: authed.practices.candidates.handler(async ({ context, input }) => ({
        people: await koalaPracticeCall(() =>
          koalaPracticeCandidates(deps.prisma, scope(context.actor), input.practiceId),
        ),
      })),
      addPerson: authed.practices.addPerson.handler(({ context, input }) =>
        one(() => addKoalaPracticePerson(deps.prisma, scope(context.actor), input)),
      ),
      removePerson: authed.practices.removePerson.handler(({ context, input }) =>
        one(() => removeKoalaPracticePerson(deps.prisma, scope(context.actor), input)),
      ),
      setArchived: authed.practices.setArchived.handler(({ context, input }) =>
        one(() => setKoalaPracticeArchived(deps.prisma, scope(context.actor), input)),
      ),
      bindChat: authed.practices.bindChat.handler(async ({ context, input }) => {
        await koalaPracticeCall(() =>
          bindKoalaPracticeWork(deps.prisma, scope(context.actor), input),
        );
        return { ok: true as const };
      }),
    },
  };
}
