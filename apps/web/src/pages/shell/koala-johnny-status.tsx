import { useLingui } from "@lingui/react/macro";
import type { KoalaJohnnyChatStatus, KoalaJohnnyPhaseView } from "@rakazo/contracts";
import { koalaJohnnyPhase } from "@rakazo/contracts";
import type { GroupAvatarMember } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useState } from "react";
import { ActiveBotGlyph } from "../../components/ai/CollaborationMarker";
import { useSpaceQueries } from "../../lib/query/query";

/** Johnny's own koala in the line: the staff's white, which no agent is given by chance. */
const JOHNNY: GroupAvatarMember[] = [{ botId: "koala-johnny", name: "Johnny", color: "white" }];
/** The koala is smaller than a working agent's, in the same 28 px slot so the words line up. */
const JOHNNY_AVATAR = 22;
const MINUTE = 60_000;

/**
 * The state of the chat's latest case for Johnny. Asked once when the chat opens and again only
 * when the chat's own stream of events says the case changed (use-thread-sync): never on a timer.
 */
function useJohnnyStatus(threadId: string | undefined) {
  const queries = useSpaceQueries();
  return useQuery(
    queries.koalaJohnnyStatus.get.queryOptions({
      input: { threadId: threadId ?? "" },
      enabled: Boolean(threadId),
      retry: false,
      staleTime: Number.POSITIVE_INFINITY,
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
    }),
  );
}

/**
 * The phase now, on the server's clock. Time alone moves it at two moments (the bridge did not
 * confirm, the direction went silent) and once a minute while Johnny works: a local timer waits
 * for the next of them. No request is made for it.
 */
function usePhase(
  status: KoalaJohnnyChatStatus | null | undefined,
  serverNow: string | undefined,
  readAt: number,
): KoalaJohnnyPhaseView | null {
  // How far the server's clock is from this device's, measured when the answer arrived.
  const skew = serverNow ? Date.parse(serverNow) - readAt : 0;
  const [, setTick] = useState(0);
  const now = Date.now() + (Number.isFinite(skew) ? skew : 0);
  const view = status ? koalaJohnnyPhase(status, now) : null;
  const delivered = status?.deliveredAt ? Date.parse(status.deliveredAt) : null;
  const nextMinute =
    view?.phase === "working" && delivered !== null
      ? delivered + (view.minutes + 1) * MINUTE
      : null;
  const next = Math.min(view?.nextChangeAt ?? Infinity, nextMinute ?? Infinity);
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    // A little past the moment, so the phase has changed when the line draws again.
    const timer = window.setTimeout(
      () => setTick((tick) => tick + 1),
      Math.min(Math.max(next - now + 50, 50), 0x7fffffff),
    );
    return () => window.clearTimeout(timer);
  }, [next, now]);
  return view;
}

/**
 * Koala fork, lo stato di Johnny si vede (22/11/2026), asked by the owner: «Non riesco a capire
 * se hai ricevuto il messaggio e se stai pensando». One compact line where a working agent shows,
 * with Johnny's koala: there while the chat's latest case is open, gone with his answer. It never
 * says «working» before the bridge confirmed it handed the case to the direction.
 */
export function KoalaJohnnyStatusLine({
  threadId,
  onChange,
}: {
  threadId: string | undefined;
  /** The line appeared, changed or left: the transcript keeps a reader at the end there. */
  onChange?: () => void;
}) {
  const { t } = useLingui();
  const read = useJohnnyStatus(threadId);
  const status = read.data?.status;
  const view = usePhase(status, read.data?.now, read.dataUpdatedAt);
  const phase = status && view ? view.phase : null;
  // «Not connected» is short so it fits a phone whole; a tap shows the full sentence. A long note
  // is cut, and a tap shows it whole.
  const [expanded, setExpanded] = useState(false);
  const caseId = status?.caseId;
  // A new case or phase folds the line back.
  useEffect(() => setExpanded(false), [caseId, phase]);
  // Runs when the line changes, not when the callback does.
  useLayoutEffect(() => onChange?.(), [phase, status?.note, expanded]);
  if (!status || !view) return null;
  const minutes = view.minutes;
  const note = status.note ?? "";
  const label =
    view.phase === "received"
      ? t`Johnny received the message`
      : view.phase === "working"
        ? t`Johnny is working`
        : view.phase === "note"
          ? t`Johnny: ${note}`
          : view.phase === "silent"
            ? t`Johnny has not answered yet`
            : t`Johnny is not connected now`;
  // Ritocco del 22/11/2026: the long sentence was cut on a phone at «Il messaggi…», losing the
  // part that reassures. The line says the short one, whole at 320; a tap opens the long one.
  const whole =
    view.phase === "offline"
      ? t`Johnny is not connected right now. The message stays in the queue: he answers as soon as he is back.`
      : undefined;
  return (
    <div
      data-testid="koala-johnny-status"
      data-phase={view.phase}
      data-koala-johnny-status
      className="min-w-0"
    >
      <ActiveBotGlyph
        bots={JOHNNY}
        label={label}
        avatarSize={JOHNNY_AVATAR}
        quiet={view.phase !== "working" && view.phase !== "note"}
        dots={view.phase === "working"}
        detail={view.phase === "working" && minutes >= 1 ? t`for ${minutes} min` : undefined}
        expanded={expanded}
        detailText={whole}
        onToggle={
          view.phase === "offline" || view.phase === "note"
            ? () => setExpanded((open) => !open)
            : undefined
        }
      />
    </div>
  );
}
