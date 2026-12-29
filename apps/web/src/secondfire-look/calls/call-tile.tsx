import { Trans } from "@lingui/react/macro";
import { Link } from "react-router-dom";
import { rowsIn, Tile } from "../home/parts";
import type { HomeModel } from "../home/use-home";
import { FollowUpRow } from "./call-row";

export function CallTile({ home, now }: { home: HomeModel; now: Date }) {
  const { calls, readings } = home;
  const waiting = calls?.followUps.length;
  const rows = calls ? [...calls.followUps, ...calls.unanswered] : [];
  return (
    <Tile
      title={<Trans context="phone list">To call back</Trans>}
      count={waiting ? <b>{waiting}</b> : null}
      reading={readings.calls}
      className="look-calls"
      action={
        <Link className="look-all" to="/app?calls">
          <Trans context="phone section">Calls</Trans>
        </Link>
      }
    >
      {(room) => (
        <ul>
          {rows.slice(0, rowsIn(room)).map((call) => (
            <FollowUpRow key={call.callId} call={call} now={now} />
          ))}
        </ul>
      )}
    </Tile>
  );
}
