import { ORPCError } from "@orpc/server";
import { koalaAnswerPendingApproval, koalaConfirmLesson } from "@rakazo/adapters";
import type {
  KoalaAgentDto,
  KoalaLessonDto,
  KoalaOutcomeDto,
  KoalaProcedureVersionDto,
} from "@rakazo/contracts";
import type { KoalaAgentView, KoalaProcedureVersionView } from "@rakazo/db";
import {
  approveKoalaOutcome,
  decideKoalaProcedure,
  KoalaPracticeError,
  koalaIsSpaceManager,
  koalaPeopleNames,
  koalaProcedureOwnedBy,
  listKoalaApprovals,
  listKoalaLessons,
  listKoalaOutcomes,
  listKoalaPendingRequests,
  listKoalaPractices,
  listKoalaProcedureProposals,
  listKoalaProcedureVersions,
  listKoalaWorkEvents,
  managedOrganizationId,
  rejectKoalaLesson,
  restoreKoalaProcedureVersion,
  revokeKoalaApproval,
} from "@rakazo/db";
import type { RouterContext } from "./context.js";

/** Koala fork, memoria fase 5: the collaboration screens as the API serves them. */
async function call<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof KoalaPracticeError)) throw error;
    if (error.code === "BAD_REQUEST")
      throw new ORPCError("BAD_REQUEST", { message: error.message });
    if (error.code === "NOT_FOUND") throw new ORPCError("NOT_FOUND", { message: error.message });
    throw new ORPCError("FORBIDDEN", { message: "Non permesso" });
  }
}

const iso = (value: Date | null) => value?.toISOString() ?? null;
const agentDto = (agent: KoalaAgentView | null): KoalaAgentDto | null =>
  agent ? { ...agent, koalaAppearance: agent.koalaAppearance ?? null } : null;

function versionDto(
  version: KoalaProcedureVersionView,
  names: ReadonlyMap<string, string>,
): KoalaProcedureVersionDto {
  return {
    id: version.id,
    skillId: version.skillId,
    lineageId: version.lineageId,
    version: version.version,
    name: version.name,
    description: version.description,
    content: version.content,
    files: version.files,
    attachmentsUnrecorded: Boolean(version.organizationId && version.files === null),
    change: version.change,
    status: version.status,
    origin: version.origin,
    byName: version.byUserId ? (names.get(version.byUserId) ?? null) : null,
    approverName: version.approverName,
    approvalChannel: version.approvalChannel,
    approvedAtInstallation: version.approvedAtInstallation,
    decidedAt: iso(version.decidedAt),
    createdAt: version.createdAt.toISOString(),
  };
}

export function koalaCollaborationRoutes({ authed, deps }: RouterContext) {
  const scope = (actor: { spaceId: string; userId: string }) => ({
    spaceId: actor.spaceId,
    userId: actor.userId,
  });
  // Koala fork, altro spazio (21/11/2026): a decision, a procedure version or a lesson this
  // person does not see in this space is «not found»; «Non permesso» stays for one they see.
  const notFound = () => new ORPCError("NOT_FOUND", { message: "Non trovato" });
  const seen = {
    approval: async (actor: { spaceId: string }, id: string) => {
      const [row] = await deps.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM koala_approvals WHERE id = ${id} AND "spaceId" = ${actor.spaceId}`;
      if (!row) throw notFound();
    },
    version: async (actor: { spaceId: string }, id: string) => {
      const [row] = await deps.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT v.id FROM koala_procedure_versions v WHERE v.id = ${id} AND ${koalaProcedureOwnedBy(actor)}`;
      if (!row) throw notFound();
    },
    lesson: async (actor: { spaceId: string }, id: string) => {
      const [row] = await deps.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM koala_lessons WHERE id = ${id} AND "spaceId" = ${actor.spaceId}`;
      if (!row) throw notFound();
    },
  };
  const lessonDto = (
    lesson: Awaited<ReturnType<typeof listKoalaLessons>>[number],
  ): KoalaLessonDto => ({
    id: lesson.id,
    practiceId: lesson.practiceId,
    content: lesson.content,
    origin: lesson.origin,
    scope: lesson.scope,
    status: lesson.status,
    privacy: lesson.privacy,
    privacyReasons: lesson.privacyReasons,
    examPassed: lesson.examPassed,
    examReason: lesson.examReason,
    fromCheck: Boolean(lesson.checkId),
    createdAt: lesson.createdAt.toISOString(),
  });
  const outcomes = async (actor: {
    spaceId: string;
    userId: string;
  }): Promise<KoalaOutcomeDto[]> => {
    const rows = await listKoalaOutcomes(deps.prisma, scope(actor));
    const practices = new Map(
      (await listKoalaPractices(deps.prisma, scope(actor), { includeArchived: true })).map(
        (practice) => [practice.id, practice.title],
      ),
    );
    return rows.map((row) => ({
      ...row,
      practiceTitle: practices.get(row.practiceId) ?? null,
      agent: agentDto(row.agent),
      createdAt: row.createdAt.toISOString(),
      decidedAt: iso(row.decidedAt),
      deliveredAt: iso(row.deliveredAt),
    }));
  };
  return {
    koalaApprovals: {
      pending: authed.koalaApprovals.pending.handler(async ({ context }) => ({
        requests: (await listKoalaPendingRequests(deps.prisma, scope(context.actor))).map(
          (request) => ({
            ...request,
            agent: agentDto(request.agent),
            createdAt: request.createdAt.toISOString(),
            expiresAt: iso(request.expiresAt),
          }),
        ),
      })),
      answer: authed.koalaApprovals.answer.handler(async ({ context, input }) => {
        const answered = await koalaAnswerPendingApproval(
          { prisma: deps.prisma, events: deps.events, jobs: deps.jobs },
          {
            pendingId: input.pendingId,
            userId: context.actor.userId,
            decision: input.decision,
            channel: "app",
          },
        );
        return { result: answered.ok ? ("answered" as const) : answered.reason };
      }),
      recent: authed.koalaApprovals.recent.handler(async ({ context, input }) => ({
        approvals: (
          await listKoalaApprovals(deps.prisma, scope(context.actor), { limit: input.limit })
        ).map((approval) => ({
          id: approval.id,
          subjectKind: approval.subjectKind,
          subjectId: approval.subjectId,
          subjectVersion: approval.subjectVersion,
          decision: approval.decision,
          approverName: approval.approverName,
          channel: approval.channel,
          decidedAt: approval.decidedAt.toISOString(),
          state: approval.state,
        })),
      })),
      revoke: authed.koalaApprovals.revoke.handler(async ({ context, input }) => {
        await seen.approval(context.actor, input.approvalId);
        return call(async () => ({
          state: await revokeKoalaApproval(
            deps.prisma,
            scope(context.actor),
            input.approvalId,
            input.reason,
          ),
        }));
      }),
    },
    koalaProcedures: {
      proposals: authed.koalaProcedures.proposals.handler(async ({ context }) => {
        const actor = scope(context.actor);
        const proposals = await listKoalaProcedureProposals(deps.prisma, actor);
        const histories = await Promise.all(
          [...new Set(proposals.map((proposal) => proposal.lineageId))].map(
            async (lineageId) =>
              [lineageId, await listKoalaProcedureVersions(deps.prisma, actor, lineageId)] as const,
          ),
        );
        const active = new Map(
          histories.map(([lineageId, versions]) => [
            lineageId,
            versions.find((version) => version.status === "active") ?? null,
          ]),
        );
        const names = await koalaPeopleNames(
          deps.prisma,
          actor,
          proposals.flatMap((proposal) => (proposal.byUserId ? [proposal.byUserId] : [])),
        );
        const [managesSpace, managedOrganization] = await Promise.all([
          koalaIsSpaceManager(deps.prisma, actor),
          proposals.some((proposal) => proposal.organizationId)
            ? managedOrganizationId(deps.prisma, actor)
            : null,
        ]);
        return {
          canDecide: managesSpace,
          proposals: proposals.map((proposal) => {
            const current = active.get(proposal.lineageId) ?? null;
            return {
              canDecide: proposal.organizationId
                ? proposal.organizationId === managedOrganization
                : managesSpace,
              proposal: versionDto(proposal, names),
              active: current ? versionDto(current, names) : null,
            };
          }),
        };
      }),
      versions: authed.koalaProcedures.versions.handler(async ({ context, input }) => {
        const actor = scope(context.actor);
        const versions = await listKoalaProcedureVersions(deps.prisma, actor, input.lineageId);
        const names = await koalaPeopleNames(
          deps.prisma,
          actor,
          versions.flatMap((version) => (version.byUserId ? [version.byUserId] : [])),
        );
        return { versions: versions.map((version) => versionDto(version, names)) };
      }),
      decide: authed.koalaProcedures.decide.handler(async ({ context, input }) => {
        await seen.version(context.actor, input.versionId);
        return call(async () => ({
          status: await decideKoalaProcedure(deps.prisma, input.versionId, input.approve, "app"),
        }));
      }),
      restore: authed.koalaProcedures.restore.handler(async ({ context, input }) => {
        await seen.version(context.actor, input.versionId);
        return call(async () => ({
          status: await restoreKoalaProcedureVersion(deps.prisma, input.versionId, "app"),
        }));
      }),
    },
    koalaLessons: {
      list: authed.koalaLessons.list.handler(async ({ context }) => ({
        lessons: (await listKoalaLessons(deps.prisma, scope(context.actor))).map(lessonDto),
      })),
      confirm: authed.koalaLessons.confirm.handler(({ context, input }) =>
        call(async () => {
          // No held-out questions are installed yet: a lesson for everyone stays proposed, with
          // the reason; one for a practice becomes the practice's.
          const result = await koalaConfirmLesson(
            { prisma: deps.prisma },
            scope(context.actor),
            input.lessonId,
            {
              channel: "app",
            },
          );
          return {
            status: result.status,
            reasons: result.status === "proposed" ? result.reasons : [],
          };
        }),
      ),
      reject: authed.koalaLessons.reject.handler(async ({ context, input }) => {
        await seen.lesson(context.actor, input.lessonId);
        return call(async () => {
          await rejectKoalaLesson(deps.prisma, scope(context.actor), input.lessonId);
          return { ok: true as const };
        });
      }),
    },
    koalaOutcomes: {
      list: authed.koalaOutcomes.list.handler(async ({ context }) => ({
        outcomes: await outcomes(context.actor),
      })),
      decide: authed.koalaOutcomes.decide.handler(({ context, input }) =>
        call(async () => {
          await approveKoalaOutcome(
            deps.prisma,
            scope(context.actor),
            input.outcomeId,
            "app",
            input.approve,
          );
          const outcome = (await outcomes(context.actor)).find((row) => row.id === input.outcomeId);
          if (!outcome) throw new KoalaPracticeError("NOT_FOUND", "Esito non trovato");
          return { outcome };
        }),
      ),
    },
    koalaWorkEvents: {
      list: authed.koalaWorkEvents.list.handler(async ({ context, input }) => {
        const actor = scope(context.actor);
        if (!(await koalaIsSpaceManager(deps.prisma, actor))) return { allowed: false, events: [] };
        const events = await listKoalaWorkEvents(deps.prisma, actor, {
          category: input.category,
          limit: input.limit,
        });
        const names = await koalaPeopleNames(
          deps.prisma,
          actor,
          events.flatMap((event) => (event.actorUserId ? [event.actorUserId] : [])),
        );
        return {
          allowed: true,
          events: events.map((event) => ({
            id: event.id,
            at: event.at.toISOString(),
            category: event.category,
            event: event.event,
            subjectKind: event.subjectKind,
            subjectId: event.subjectId,
            actorName: event.actorUserId ? (names.get(event.actorUserId) ?? null) : null,
            actorKind: event.actorKind,
            channel: event.channel,
            detail: event.detail,
            metrics: event.metrics,
          })),
        };
      }),
    },
  };
}
