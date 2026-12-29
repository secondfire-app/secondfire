import "./watch-job.css";
import { ph } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useTimeout } from "@secondfire/chat-ui/hooks";
import type { RunActivityRow } from "@secondfire/contracts";
import { waitText } from "@secondfire/i18n/secondfire-home";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  SCREEN_FRAME_LOAD_TIMEOUT_MS,
  screenFrameMessage,
  screenIframeSandbox,
} from "../../lib/computers/computer-screen";
import { appVisible } from "../../lib/platform/app-visible";
import { useEventListener } from "../../lib/use-event-listener";
import { useMinute } from "../clock";
import { BotFace, chatPath } from "../home/parts";
import type { HomeModel } from "../home/use-home";
import { Icon } from "../icons";
import { useLookQueries } from "../look-reads";
import { watchOneScreen } from "./close-screen";
import type { ScreenView } from "./read-screen";
import { readScreen } from "./read-screen";

export function WatchJob({
  run,
  home,
  stop,
}: {
  run: RunActivityRow;
  home: HomeModel;
  stop: (restore?: boolean) => void;
}) {
  const { t } = useLingui();
  const now = useMinute();
  const queries = useLookQueries();
  const holder = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const [view, setView] = useState<ScreenView | null>();
  const [live, setLive] = useState(false);
  const { botId, botName: name } = run;
  const started = run.home?.startedAt;
  useLayoutEffect(() => {
    close.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (!appVisible.now() || !navigator.onLine) {
      stop();
      return;
    }
    const owner = new AbortController();
    const finish = () => {
      owner.abort();
      stop();
    };
    const forget = watchOneScreen(queries, finish);
    const unsubscribe = appVisible.watch((visible) => {
      if (!visible) finish();
    });
    const observer =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(([entry]) => {
            if (entry && !entry.isIntersecting) finish();
          })
        : null;
    if (holder.current) observer?.observe(holder.current);
    void readScreen(queries, botId, owner.signal).then(
      (result) => {
        if (!owner.signal.aborted) setView(result);
      },
      () => {
        if (!owner.signal.aborted) setView(null);
      },
    );
    return () => {
      owner.abort();
      observer?.disconnect();
      unsubscribe();
      forget();
    };
  }, [queries, botId, stop]);
  useEventListener(window, "offline", () => stop());
  useEventListener(window, "keydown", (event) => {
    if (
      event.key === "Escape" &&
      !event.defaultPrevented &&
      holder.current?.contains(document.activeElement)
    ) {
      event.preventDefault();
      stop(true);
    }
  });
  useEventListener(window, "message", (event) => {
    if (!frame.current || event.source !== frame.current.contentWindow) return;
    const state = screenFrameMessage(event.data)?.rakazoScreen;
    if (state === "connected") setLive(true);
    if (state === "failed" || state === "disconnected") setView(null);
  });
  useTimeout(() => setView(null), view && !live ? SCREEN_FRAME_LOAD_TIMEOUT_MS : null, view);
  useTimeout(() => setView(null), view ? Math.max(0, view.expiresAt - Date.now()) : null, view);

  return (
    <div ref={holder} className="look-watch">
      {view ? (
        <iframe
          title={t`Screen of ${ph({ name })}`}
          ref={frame}
          name="secondfire-computer-thumbnail"
          tabIndex={-1}
          inert
          referrerPolicy="no-referrer"
          sandbox={screenIframeSandbox(view.url)}
          src={view.url}
        />
      ) : null}
      {view === null || !live ? (
        <span className="look-watch-state" role="status">
          {view === null ? <Trans>Screen unavailable</Trans> : <Trans>Opening screen…</Trans>}
        </span>
      ) : null}
      <Link
        to={chatPath(run)}
        className="look-watch-chat"
        aria-label={t`Open chat with ${ph({ name })}`}
      >
        <span>
          <BotFace bot={home.botById.get(botId)} size={20} activity="working" />
          <b>{name}</b>
          {started && Date.parse(started) <= now.getTime() ? (
            <time dateTime={started}>{waitText(started, now)}</time>
          ) : null}
        </span>
      </Link>
      <button
        ref={close}
        className="look-watch-close"
        type="button"
        onClick={() => stop(true)}
        aria-label={t`Stop watching`}
      >
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}
