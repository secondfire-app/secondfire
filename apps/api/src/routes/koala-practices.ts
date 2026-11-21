import { ORPCError } from "@orpc/server";
import type { KoalaPracticeDto, KoalaProjectDto } from "@rakazo/contracts";
import type { KoalaPracticeView, KoalaProject } from "@rakazo/db";
import {
  addKoalaPracticePerson,
  addKoalaProjectAgent,
  bindKoalaPracticeWork,
  createKoalaPractice,
  deleteKoalaProject,
  getKoalaProject,
  KoalaPracticeError,
  koalaPracticeCandidates,
  listKoalaPractices,
  listKoalaProjectFiles,
  listKoalaProjects,
  removeKoalaPracticePerson,
  removeKoalaProjectAgent,
  restoreKoalaProject,
  setKoalaPracticeArchived,
  setKoalaProjectPinned,
  updateKoalaProject,
} from "@rakazo/db";
import {
  createKoalaProjectChat,
  koalaProjectMemory,
  moveKoalaProjectChat,
} from "../koala-project-chat.js";
import type { RouterContext } from "./context.js";

/** Koala fork, memoria fase 2: the screen's view of a practice. */
export function koalaPracticeDto(practice: KoalaPracticeView): KoalaPracticeDto {
  return {
    ...practice,
    createdAt: practice.createdAt.toISOString(),
    archivedAt: practice.archivedAt?.toISOString() ?? null,
    doneAt: practice.doneAt?.toISOString() ?? null,
    deletedAt: practice.deletedAt?.toISOString() ?? null,
    members: practice.members.map((member) => ({
      ...member,
      addedAt: member.addedAt.toISOString(),
    })),
  };
}

/** Koala fork, progetti: the screen's view of a project. */
export function koalaProjectDto(project: KoalaProject): KoalaProjectDto {
  return {
    ...koalaPracticeDto(project),
    pinned: project.pinned,
    createdByUserId: project.createdByUserId,
    chats: project.chats.map(({ practiceId: _practice, ...chat }) => ({
      ...chat,
      createdAt: chat.createdAt.toISOString(),
      updatedAt: chat.updatedAt.toISOString(),
    })),
    agents: project.agents,
    fileCount: project.fileCount,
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
    // «Non permesso» only to who sees the project and may not manage it. A write the database
    // refused says no more than a missing row: an identifier of another space answers like one
    // that never existed (koala-other-space.postgres.test.ts).
    if (error.code === "FORBIDDEN" && !error.refusedWrite)
      throw new ORPCError("FORBIDDEN", { message: error.message });
    throw new ORPCError("NOT_FOUND", { message: "Progetto non trovato" });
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
  const project = async (work: () => Promise<KoalaProject>) => ({
    project: koalaProjectDto(await koalaPracticeCall(work)),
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
      // Koala fork, progetti (21/11/2026).
      projects: authed.practices.projects.handler(async ({ context, input }) => {
        const [projects, [insider]] = await Promise.all([
          listKoalaProjects(deps.prisma, scope(context.actor), input),
          deps.prisma.$queryRaw<Array<{ ok: boolean }>>`
            SELECT koala_practice_insider(${context.actor.spaceId}) AS ok`,
        ]);
        return { projects: projects.map(koalaProjectDto), canCreate: Boolean(insider?.ok) };
      }),
      project: authed.practices.project.handler(async ({ context, input }) => {
        const project = await koalaPracticeCall(() =>
          getKoalaProject(deps.prisma, scope(context.actor), input.practiceId),
        );
        const files = await listKoalaProjectFiles(
          deps.prisma,
          scope(context.actor),
          input.practiceId,
        );
        return {
          project: koalaProjectDto(project),
          files: files.map((file) => ({ ...file, at: file.at.toISOString() })),
          memory: await koalaProjectMemory(
            deps,
            context.actor,
            project.memoryFolder,
            context.sessionId,
          ),
        };
      }),
      update: authed.practices.update.handler(({ context, input }) =>
        project(() => updateKoalaProject(deps.prisma, scope(context.actor), input)),
      ),
      setPinned: authed.practices.setPinned.handler(({ context, input }) =>
        project(() => setKoalaProjectPinned(deps.prisma, scope(context.actor), input)),
      ),
      remove: authed.practices.remove.handler(({ context, input }) =>
        project(() => deleteKoalaProject(deps.prisma, scope(context.actor), input)),
      ),
      restore: authed.practices.restore.handler(({ context, input }) =>
        project(() => restoreKoalaProject(deps.prisma, scope(context.actor), input)),
      ),
      addAgent: authed.practices.addAgent.handler(({ context, input }) =>
        project(() => addKoalaProjectAgent(deps.prisma, scope(context.actor), input)),
      ),
      removeAgent: authed.practices.removeAgent.handler(({ context, input }) =>
        project(() => removeKoalaProjectAgent(deps.prisma, scope(context.actor), input)),
      ),
      createChat: authed.practices.createChat.handler(({ context, input }) =>
        koalaPracticeCall(() => createKoalaProjectChat(deps, context.actor, input)),
      ),
      moveChat: authed.practices.moveChat.handler(({ context, input }) =>
        koalaPracticeCall(() => moveKoalaProjectChat(deps, context.actor, input)),
      ),
    },
  };
}
