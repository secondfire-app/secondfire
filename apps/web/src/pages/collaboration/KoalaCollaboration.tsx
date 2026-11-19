import { Trans, useLingui } from "@lingui/react/macro";
import type { KoalaProcedureVersionDto } from "@rakazo/contracts";
import { toast, useSidebar } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { useState } from "react";
import type { NavigateFunction } from "react-router-dom";
import { useMatch } from "react-router-dom";
import { useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";
import type { KoalaCollaborationTab } from "./koala-collaboration-views";
import {
  KoalaCollaborationTabs,
  KoalaLessonsView,
  KoalaOutcomesView,
  KoalaPendingRequestsView,
  KoalaProcedureProposalsView,
  KoalaWorkEventsView,
} from "./koala-collaboration-views";

/**
 * Koala fork, memoria fase 5: «Approvazioni». Requests waiting for this person, proposed
 * procedures, proposed lessons, important outcomes to approve, and the event log for the owner
 * and the administrators.
 */
export const KOALA_COLLABORATION_PATH = "/app/approvals";

export function useKoalaCollaborationRoute() {
  return Boolean(useMatch(KOALA_COLLABORATION_PATH));
}

export function KoalaCollaboration({
  card = false,
  navigate,
  setMobileSidebarOpen,
}: {
  card?: boolean;
  navigate: NavigateFunction;
  setMobileSidebarOpen: (value: boolean) => void;
}) {
  const active = useKoalaCollaborationRoute();
  if (card)
    return (
      <CollaborationCard
        active={active}
        onOpen={() => {
          setMobileSidebarOpen(false);
          navigate(KOALA_COLLABORATION_PATH);
        }}
      />
    );
  return active ? <KoalaCollaborationPage /> : null;
}

function CollaborationCard({ active, onOpen }: { active: boolean; onOpen: () => void }) {
  const { t } = useLingui();
  const { state, isMobile } = useSidebar();
  const queries = useSpaceQueries();
  const pending = useQuery({
    ...queries.koalaApprovals.pending.queryOptions({ input: {} }),
    refetchInterval: 60_000,
  });
  const count = pending.data?.requests.length ?? 0;
  const mini = state === "collapsed" && !isMobile;
  const label = t`Approvals`;
  return (
    <button
      data-testid="sidebar-approvals"
      type="button"
      title={mini ? label : undefined}
      aria-label={count ? t`${label}, ${count} waiting` : label}
      aria-current={active ? "page" : undefined}
      onClick={onOpen}
      className={`mx-2.5 mb-1.5 flex h-11 shrink-0 items-center gap-3.5 rounded-xl px-3.5 font-medium hover:bg-sidebar-accent ${active ? "bg-sidebar-accent" : ""} ${mini ? "justify-center px-0" : ""}`}
    >
      <span className="relative grid size-8 place-items-center">
        <ShieldCheck size={18} />
        {count && mini ? (
          <span className="absolute top-1 right-1 size-2 rounded-full bg-primary" />
        ) : null}
      </span>
      {!mini ? <span className="flex-1 text-left">{label}</span> : null}
      {!mini && count ? (
        <span className="rounded-full bg-primary px-2 text-label text-primary-foreground">
          {count}
        </span>
      ) : null}
    </button>
  );
}

export function KoalaCollaborationPage() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const rpc = useSpaceRpc();
  const client = useQueryClient();
  const [tab, setTab] = useState<KoalaCollaborationTab>("requests");
  const [busy, setBusy] = useState<string | null>(null);
  const [history, setHistory] = useState<Record<string, KoalaProcedureVersionDto[] | undefined>>(
    {},
  );
  const pending = useQuery(queries.koalaApprovals.pending.queryOptions({ input: {} }));
  const procedures = useQuery(queries.koalaProcedures.proposals.queryOptions({ input: {} }));
  const lessons = useQuery(queries.koalaLessons.list.queryOptions({ input: {} }));
  const outcomes = useQuery(queries.koalaOutcomes.list.queryOptions({ input: {} }));
  const events = useQuery(queries.koalaWorkEvents.list.queryOptions({ input: {} }));
  const refresh = () =>
    Promise.all(
      [
        queries.koalaApprovals.key(),
        queries.koalaProcedures.key(),
        queries.koalaLessons.key(),
        queries.koalaOutcomes.key(),
        queries.koalaWorkEvents.key(),
      ].map((queryKey) => client.invalidateQueries({ queryKey })),
    );
  const act = (id: string, work: () => Promise<unknown>, done: (result: unknown) => string) => {
    setBusy(id);
    void work()
      .then(async (result) => {
        await refresh();
        toast.success(done(result));
      })
      .catch(() => toast.error(t`It did not go through. Try again.`))
      .finally(() => setBusy(null));
  };
  const showHistory = (lineageId: string) => {
    if (history[lineageId]) return setHistory({ ...history, [lineageId]: undefined });
    void rpc.koalaProcedures
      .versions({ lineageId })
      .then((result) => setHistory((current) => ({ ...current, [lineageId]: result.versions })))
      .catch(() => toast.error(t`Could not load the versions.`));
  };
  const loading = (
    <p className="text-muted-foreground">
      <Trans>Loading…</Trans>
    </p>
  );
  const failed = <p role="alert">{t`Could not load this list.`}</p>;
  const content = () => {
    if (tab === "requests")
      return pending.isError ? (
        failed
      ) : !pending.data ? (
        loading
      ) : (
        <KoalaPendingRequestsView
          requests={pending.data.requests}
          busy={busy}
          onAnswer={(request, decision) =>
            act(
              request.id,
              () => rpc.koalaApprovals.answer({ pendingId: request.id, decision }),
              (result) =>
                (result as { result: string }).result === "answered"
                  ? decision === "allow"
                    ? t`Approved: the work resumes where it paused.`
                    : t`Denied: the work resumes without that action.`
                  : t`This request no longer waits for an answer.`,
            )
          }
        />
      );
    if (tab === "procedures")
      return procedures.isError ? (
        failed
      ) : !procedures.data ? (
        loading
      ) : (
        <KoalaProcedureProposalsView
          proposals={procedures.data.proposals}
          canDecide={procedures.data.canDecide}
          busy={busy}
          history={history}
          onHistory={showHistory}
          onDecide={(proposal, approve) =>
            act(
              proposal.id,
              () => rpc.koalaProcedures.decide({ versionId: proposal.id, approve }),
              () =>
                approve
                  ? t`Procedure approved: it is the active version now.`
                  : t`Proposal rejected.`,
            )
          }
          onRestore={(version) =>
            act(
              version.id,
              () => rpc.koalaProcedures.restore({ versionId: version.id }),
              () => t`Back to v${version.version}: it is the active version now.`,
            )
          }
        />
      );
    if (tab === "lessons")
      return lessons.isError ? (
        failed
      ) : !lessons.data ? (
        loading
      ) : (
        <KoalaLessonsView
          lessons={lessons.data.lessons}
          busy={busy}
          onConfirm={(lesson) =>
            act(
              lesson.id,
              () => rpc.koalaLessons.confirm({ lessonId: lesson.id }),
              (result) => {
                const { status, reasons } = result as { status: string; reasons: string[] };
                return status === "active"
                  ? t`Lesson confirmed.`
                  : (reasons[0] ?? t`The lesson stays proposed.`);
              },
            )
          }
          onReject={(lesson) =>
            act(
              lesson.id,
              () => rpc.koalaLessons.reject({ lessonId: lesson.id }),
              () => t`Lesson rejected.`,
            )
          }
        />
      );
    if (tab === "outcomes")
      return outcomes.isError ? (
        failed
      ) : !outcomes.data ? (
        loading
      ) : (
        <KoalaOutcomesView
          outcomes={outcomes.data.outcomes}
          busy={busy}
          onDecide={(outcome, approve) =>
            act(
              outcome.id,
              () => rpc.koalaOutcomes.decide({ outcomeId: outcome.id, approve }),
              () =>
                approve ? t`Approved: it can be sent now.` : t`Rejected: it will not be sent.`,
            )
          }
        />
      );
    return events.isError ? (
      failed
    ) : !events.data ? (
      loading
    ) : (
      <KoalaWorkEventsView events={events.data.events} />
    );
  };
  return (
    <section className="min-h-0 flex-1 overflow-auto bg-background">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6">
        <header className="flex flex-col gap-1">
          <h1 className="font-medium text-foreground text-heading3">
            <Trans>Approvals</Trans>
          </h1>
          <p className="text-muted-foreground text-body-sm">
            <Trans>
              What waits for a person: requests from the agents, changes to procedures, lessons and
              outcomes for clients. Every decision keeps your name, the time and where you answered.
            </Trans>
          </p>
        </header>
        <KoalaCollaborationTabs
          tab={tab}
          onTab={setTab}
          showEvents={events.data?.allowed === true}
          counts={{
            requests: pending.data?.requests.length,
            procedures: procedures.data?.proposals.length,
            lessons: lessons.data?.lessons.filter((lesson) => lesson.status === "proposed").length,
            outcomes: outcomes.data?.outcomes.filter((outcome) => outcome.status === "proposed")
              .length,
          }}
        />
        {content()}
      </div>
    </section>
  );
}
