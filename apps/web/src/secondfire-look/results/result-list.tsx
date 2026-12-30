import { Trans, useLingui } from "@lingui/react/macro";
import type { HomeResult } from "@secondfire/contracts";
import { showReversingMarks } from "@secondfire/core";
import { endedText } from "@secondfire/i18n/secondfire-home";
import { useLayoutEffect, useRef } from "react";
import { Bones, ChatFace, chatPath, Dot, NotFresh, Row } from "../home/parts";
import type { HomeModel } from "../home/use-home";
import { readingOf } from "../home/use-home";
import { Icon } from "../icons";
import type { ResultRead, Week } from "./use-results";
import { useResults } from "./use-results";

type Parts = { home: HomeModel; now: Date };

export function resultPath(job: HomeResult) {
  const path = chatPath(job);
  return job.messageId ? `${path}?m=${encodeURIComponent(job.messageId)}` : path;
}

export function ResultRows({ home, now, rows }: Parts & { rows: HomeResult[] }) {
  const { t } = useLingui();
  return (
    <ul>
      {rows.map((job) => {
        const bot = home.botById.get(job.botId);
        const chat = (job.groupId && home.groupById.get(job.groupId)?.name) || bot?.name;
        if (!chat) return null;
        return (
          <Row
            key={job.runId}
            to={resultPath(job)}
            face={<ChatFace run={job} chats={home} size={26} activity="finished" />}
            title={showReversingMarks(job.label || (job.automated ? t`Automation` : chat))}
            detail={
              <>
                {job.label || job.automated ? (
                  <>
                    {showReversingMarks(chat)}
                    <Dot />
                  </>
                ) : null}
                <time dateTime={job.completedAt}>{endedText(job.completedAt, now)}</time>
              </>
            }
            end={<Icon name="check" />}
          />
        );
      })}
    </ul>
  );
}

export function ResultList({ home, now, read }: Parts & { read: ResultRead }) {
  const { data, hasNextPage, fetchNextPage, isFetchingNextPage } = read;
  const list = useRef<HTMLDivElement>(null);
  const reading = readingOf(read);
  const focusRow = useRef<number | null>(null);
  useLayoutEffect(() => {
    const before = focusRow.current;
    if (before === null || read.isFetching) return;
    focusRow.current = null;
    list.current?.querySelectorAll<HTMLAnchorElement>(".look-row")[before]?.focus();
  }, [read.isFetching, data]);
  function more() {
    if (read.isFetching) return;
    focusRow.current = list.current?.querySelectorAll(".look-row").length ?? 0;
    void fetchNextPage({ cancelRefetch: false });
  }
  return (
    <div ref={list} aria-busy={reading.missing === "waiting" || isFetchingNextPage}>
      {reading.missing === "waiting" ? <Bones rows={3} /> : null}
      {data?.items.length ? (
        <ResultRows home={home} now={now} rows={data.items} />
      ) : !reading.missing ? (
        <p className="look-nothing">
          <Trans>No completed jobs to show</Trans>
        </p>
      ) : null}
      <NotFresh reading={reading} />
      {hasNextPage && data ? (
        <button
          type="button"
          className="look-button look-older"
          data-tone="page"
          onClick={more}
          aria-disabled={read.isFetching}
        >
          <Trans>Show older jobs</Trans>
        </button>
      ) : null}
    </div>
  );
}

export function WeekList({ home, now, week }: Parts & { week: Week }) {
  const read = useResults(now, true, true, week);
  return <ResultList read={read} home={home} now={now} />;
}
