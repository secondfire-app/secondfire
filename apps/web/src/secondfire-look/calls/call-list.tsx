import { Trans, useLingui } from "@lingui/react/macro";
import { showReversingMarks } from "@secondfire/core";
import { SectionHeading } from "@secondfire/ui-web";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useSave } from "../../lib/query/query";
import { Bones, NotFresh } from "../home/parts";
import type { HomeModel } from "../home/use-home";
import { Icon } from "../icons";
import { useLookQueries, useWindowSpaceId } from "../look-reads";
import { useOnline } from "../online";
import { ActiveCall, FollowUpRow } from "./call-row";

export function CallList({ home, now }: { home: HomeModel; now: Date }) {
  const {
    calls,
    readings: { calls: reading },
  } = home;
  const { t } = useLingui();
  const online = useOnline();
  const queries = useLookQueries();
  const [changed, setChanged] = useState<boolean>();
  const message = useRef<HTMLParagraphElement>(null);
  const done = useSave<string, boolean>({
    spaceId: useWindowSpaceId(),
    save: (callId, rpc) => rpc.phoneCalls.finishFollowUp({ callId }),
    stale: [queries.phoneCalls.home.key()],
    failed: t`Could not update the call`,
    onSaved: (saved) => {
      setChanged(saved);
      if (!document.activeElement || document.activeElement === document.body)
        message.current?.focus();
    },
  });
  if (reading.missing === "waiting") return <Bones rows={3} />;
  return (
    <>
      <Link className="look-button" to="/app?settings=voice" replace>
        <Icon name="settings" size={16} />
        <Trans>Set up the voice for calls</Trans>
      </Link>
      <NotFresh reading={reading} />
      <p ref={message} className="look-call-update" tabIndex={-1} role="status">
        {changed === undefined ? null : changed ? (
          <Trans>Call marked as done</Trans>
        ) : (
          <Trans>This call is no longer waiting</Trans>
        )}
      </p>
      {!reading.missing && !reading.old && !calls ? (
        <p className="look-quiet">
          <Trans>Calls are unavailable in this Space.</Trans>
        </p>
      ) : null}
      {calls?.live.length && online && !reading.old ? (
        <>
          <SectionHeading variant="label" className="look-destinations">
            <Trans context="phone list">Now</Trans>
          </SectionHeading>
          <ul>
            {calls.live.map((call) => (
              <ActiveCall key={call.callId} call={call} home={home} />
            ))}
          </ul>
        </>
      ) : null}
      {calls?.followUps.length ? (
        <>
          <SectionHeading variant="label" className="look-destinations">
            <Trans context="phone list">To call back</Trans>
          </SectionHeading>
          <ul>
            {calls.followUps.map((call) => {
              const name = showReversingMarks(call.label);
              return (
                <FollowUpRow
                  key={call.callId}
                  call={call}
                  now={now}
                  action={
                    <button
                      type="button"
                      className="look-button"
                      disabled={!online || done.pending || reading.old}
                      aria-label={t`Mark the call with ${name} as done`}
                      onClick={() => {
                        setChanged(undefined);
                        done.run(call.callId);
                      }}
                    >
                      {done.pending && done.input === call.callId ? (
                        <Trans context="finishing a call">Saving…</Trans>
                      ) : (
                        <Trans context="phone list">Mark as done</Trans>
                      )}
                    </button>
                  }
                />
              );
            })}
          </ul>
        </>
      ) : null}
      {calls?.unanswered.length ? (
        <>
          <SectionHeading variant="label" className="look-destinations">
            <Trans context="phone list">Unanswered</Trans>
          </SectionHeading>
          <ul>
            {calls.unanswered.map((call) => (
              <FollowUpRow key={call.callId} call={call} now={now} />
            ))}
          </ul>
        </>
      ) : null}
      {calls && !calls.followUps.length && !reading.old ? (
        <p className="look-quiet">
          <Trans>Nobody is waiting for a call back.</Trans>
        </p>
      ) : null}
    </>
  );
}
