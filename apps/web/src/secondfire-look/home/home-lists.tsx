import { i18n } from "@lingui/core";
import { Trans, useLingui } from "@lingui/react/macro";
import type { Routine } from "@secondfire/contracts";
import { canRetryRun, normalizeRunError, runErrorOffersRetry } from "@secondfire/core";
import type { HomeJob } from "@secondfire/core/secondfire-home";
import { cronLabels } from "@secondfire/i18n/cron";
import { translateRunError } from "@secondfire/i18n/run-error";
import { endedText, jobTitle } from "@secondfire/i18n/secondfire-home";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useQueryUserId, useSave } from "../../lib/query/query";
import { spaceChanged } from "../../lib/query/space-changes";
import { routineTriggerSummary } from "../../pages/routines/RoutineList";
import { CallList } from "../calls/call-list";
import { CompanyStatus } from "../company/other-requests";
import { useLookQueries, useWindowSpaceId } from "../look-reads";
import { useOnline } from "../online";
import { ResultList, WeekList } from "../results/result-list";
import { watchScrollEdges } from "../scroll-edges";
import { BotDestinations } from "./bot-destinations";
import { ComputerRows } from "./computer-tile";
import { DayList } from "./day-list";
import { HomeDialog } from "./home-dialog";
import type { HomeParts } from "./home-page";
import { RequestRows, requestRows } from "./needs-you-tile";
import { Bones, BotFace, ChatFace, chatName, chatPath, Dot, NotFresh, Row } from "./parts";
import type { HomeModel } from "./use-home";
import { FinishedRows, routinePath, StartRow, WorkingRows } from "./work-tiles";

export type HomeListName =
  | "requests"
  | "working"
  | "finished"
  | "thisWeek"
  | "lastWeek"
  | "automations"
  | "failed"
  | "day"
  | "calls"
  | "computers";

/** The whole of a list that a tile shows only in part, from what Home has already read. */
export function HomeListDialog({
  list,
  home,
  now,
  day,
  layout,
  onClose,
}: Pick<HomeParts, "home" | "now" | "day" | "layout"> & {
  list: HomeListName;
  onClose: () => void;
}) {
  const today = home.results.data || home.results.isLoading;
  const titles = {
    requests: <Trans context="cards waiting for the person">Needs you</Trans>,
    working: <Trans>At work now</Trans>,
    finished: today ? <Trans>Jobs finished today</Trans> : <Trans>Last finished chats</Trans>,
    thisWeek: <Trans>Automations completed this week</Trans>,
    lastWeek: <Trans>Automations completed last week</Trans>,
    automations: <Trans>Automations</Trans>,
    computers: <Trans>Bot computers</Trans>,
    calls: <Trans context="phone section">Calls</Trans>,
    failed: <Trans>Jobs that did not succeed today</Trans>,
    day: <Trans>Today's schedule</Trans>,
  };
  return (
    <HomeDialog
      className="look-list"
      testId={`home-list-${list}`}
      title={titles[list]}
      onClose={onClose}
    >
      <div className="look-list-scroll" ref={watchScrollEdges}>
        {list === "requests" ? <AllRequests home={home} now={now} layout={layout} /> : null}
        {list === "working" ? <WorkingRows home={home} now={now} /> : null}
        {list === "finished" ? (
          today ? (
            <ResultList home={home} now={now} read={home.results} />
          ) : (
            <FinishedRows home={home} now={now} />
          )
        ) : null}
        {list === "thisWeek" || list === "lastWeek" ? (
          <WeekList week={list} home={home} now={now} />
        ) : null}
        {list === "automations" ? <AllAutomations home={home} now={now} /> : null}
        {list === "calls" ? <CallList home={home} now={now} /> : null}
        {list === "computers" ? (
          <>
            <ComputerRows home={home} />
            <BotDestinations home={home} section="computers" />
          </>
        ) : null}
        {list === "failed" ? <FailedJobs home={home} now={now} /> : null}
        {list === "day" ? <DayList home={home} now={now} day={day} /> : null}
      </div>
    </HomeDialog>
  );
}

function AllRequests({ home, now, layout }: Pick<HomeParts, "home" | "now" | "layout">) {
  const { needs, readings } = home;
  if (!needs)
    return readings.needs.missing === "waiting" ? (
      <Bones rows={3} />
    ) : (
      <NotFresh reading={readings.needs} />
    );
  if (!needs.count && !home.company.links.length)
    return home.company.pending || home.company.failed ? (
      <CompanyStatus company={home.company} />
    ) : (
      <p className="look-quiet">
        <Trans>Nothing to confirm</Trans>
      </p>
    );
  const rows = [...needs.cards.slice(0, 1), ...requestRows(needs, home.company.links)];
  return (
    <>
      <CompanyStatus company={home.company} />
      <ul>
        <RequestRows rows={rows} home={home} now={now} layout={layout} />
      </ul>
    </>
  );
}

function AllAutomations({ home, now }: { home: HomeModel; now: Date }) {
  if (home.readings.automations.missing === "waiting") return <Bones rows={3} />;
  return (
    <>
      <NotFresh reading={home.readings.automations} />
      <RoutineRows home={home} now={now} />
      <BotDestinations home={home} section="automations" />
    </>
  );
}

function RoutineRows({ home, now }: { home: HomeModel; now: Date }) {
  const { late, today, tomorrow, later } = home.starts;
  const timed = [...today, ...tomorrow, ...later];
  const listed = new Set([...late, ...timed].map(({ routine }) => routine.id));
  const labels = cronLabels(i18n.locale);
  const when = (routine: Routine) => routineTriggerSummary(routine, labels, i18n.locale);
  const line = (botId: string, routine: Routine) => (
    <>
      {home.botById.get(botId)?.name}
      <Dot />
      {when(routine)}
    </>
  );
  // Those that wait for an event have no time to show, and the paused ones go last.
  const untimed = home.routines
    .flatMap(({ botId, routines }) => routines.map((routine) => ({ botId, routine })))
    .filter(({ routine }) => !listed.has(routine.id))
    .sort((a, b) => Number(b.routine.active) - Number(a.routine.active));
  return (
    <ul>
      {late.map((start) => (
        <StartRow key={start.routine.id} start={start} home={home} now={now} late />
      ))}
      {timed.map((start) => (
        <StartRow
          key={start.routine.id}
          start={start}
          home={home}
          now={now}
          detail={line(start.botId, start.routine)}
        />
      ))}
      {untimed.map(({ botId, routine }) => (
        <Row
          key={routine.id}
          to={routinePath({ botId, routine })}
          face={<BotFace bot={home.botById.get(botId)} size={26} />}
          title={routine.name}
          detail={line(botId, routine)}
        />
      ))}
    </ul>
  );
}

function FailedJobs({ home, now }: { home: HomeModel; now: Date }) {
  const { failed } = home.jobs;
  // One that runs again leaves the list, and the last one leaves this behind.
  if (failed.length === 0)
    return (
      <p className="look-quiet">
        <Trans>No job is left to retry.</Trans>
      </p>
    );
  return (
    <ul>
      {failed.map((job) => (
        <FailedJob key={job.run.runId} job={job} home={home} now={now} />
      ))}
    </ul>
  );
}

/** Why a job stopped, read only once the person asks, and a retry where the chat offers one too. */
function FailedJob({ job, home, now }: { job: HomeJob; home: HomeModel; now: Date }) {
  const { t } = useLingui();
  const queries = useLookQueries();
  const spaceId = useWindowSpaceId();
  const userId = useQueryUserId();
  const online = useOnline();
  const { run } = job;
  const chat = run.groupId ? { groupId: run.groupId } : { botId: run.botId };
  const thread = useQuery(queries.threads.get.queryOptions({ input: chat }));
  const last = thread.data?.run?.id === run.runId ? thread.data.run : null;
  const error = last?.error ? normalizeRunError(last.error, translateRunError, i18n.locale) : null;
  const retry = useSave({
    spaceId,
    save: (_, rpc) => rpc.threads.retry({ ...chat, runId: run.runId }),
    failed: t`Could not retry the job`,
    onSaved: () => spaceChanged("runs"),
  });
  const canRetry = canRetryRun(last, userId) && (!error || runErrorOffersRetry(error));
  const reading = thread.isPending && thread.fetchStatus === "fetching";
  return (
    <li className="look-failed-job">
      <Link className="look-row" to={chatPath(run)}>
        <ChatFace run={run} chats={home} size={28} />
        <span className="look-row-text">
          <b>{jobTitle(job)}</b>
          <span>
            {chatName(run, home)}
            {reading ? null : (
              <>
                <Dot />
                {error?.summary ?? <Trans>The reason is in the chat.</Trans>}
              </>
            )}
          </span>
        </span>
        <time dateTime={run.updatedAt}>{endedText(run.updatedAt, now)}</time>
      </Link>
      {canRetry ? (
        <button
          type="button"
          className="look-button"
          data-tone="open"
          disabled={retry.pending || !online}
          onClick={() => retry.run()}
        >
          {retry.pending ? <Trans>Retrying…</Trans> : <Trans>Retry</Trans>}
        </button>
      ) : null}
    </li>
  );
}
