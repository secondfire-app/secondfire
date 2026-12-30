import { Trans } from "@lingui/react/macro";
import { useNow } from "@secondfire/chat-ui/hooks";
import type { HomeCall } from "@secondfire/contracts";
import { showReversingMarks } from "@secondfire/core";
import { endedText } from "@secondfire/i18n/secondfire-home";
import type { ReactNode } from "react";
import { useSyncExternalStore } from "react";
import { appVisible } from "../../lib/platform/app-visible";
import { BotFace, chatPath, Dot, Row } from "../home/parts";
import type { HomeModel } from "../home/use-home";
import { Icon } from "../icons";
import { VoiceWave } from "../voice-wave";
import "./calls.css";

function reason(call: HomeCall) {
  const goal = showReversingMarks(call.goal);
  switch (call.status) {
    case "busy":
      return (
        <>
          <Trans context="phone line">Busy</Trans>
          <Dot />
          {goal}
        </>
      );
    case "no_answer":
      return (
        <>
          <Trans context="phone line">No answer</Trans>
          <Dot />
          {goal}
        </>
      );
    case "change":
      return (
        <>
          <Trans context="call to return">Change requested</Trans>
          <Dot />
          {goal}
        </>
      );
    default:
      return goal;
  }
}

const card = (call: HomeCall) => `${chatPath(call)}?m=${encodeURIComponent(call.messageId)}`;

export function FollowUpRow({
  call,
  now,
  action,
}: {
  call: HomeCall;
  now: Date;
  action?: ReactNode;
}) {
  return (
    <Row
      to={card(call)}
      face={
        <span className="look-handset">
          <Icon name="phone" size={15} />
        </span>
      }
      title={<bdi>{showReversingMarks(call.label)}</bdi>}
      detail={reason(call)}
      end={
        call.endedAt ? <time dateTime={call.endedAt}>{endedText(call.endedAt, now)}</time> : null
      }
      action={action}
    />
  );
}

function ConnectionTime({ since }: { since: string }) {
  const visible = useSyncExternalStore(appVisible.watch, appVisible.now);
  const now = useNow(visible ? 1000 : null);
  const seconds = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  return (
    <time dateTime={since}>
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </time>
  );
}

export function ActiveCall({ call, home }: { call: HomeCall; home: HomeModel }) {
  const bot = home.botById.get(call.botId);
  const name = showReversingMarks(call.label);
  return (
    <Row
      to={card(call)}
      face={<BotFace bot={bot} size={26} activity="working" />}
      title={bot ? showReversingMarks(bot.name) : name}
      detail={
        <span className="look-shine">
          {call.status === "connected" ? (
            <Trans>
              On the phone with <bdi>{name}</bdi>
            </Trans>
          ) : call.status === "on_hold" ? (
            <Trans>
              <bdi>{name}</bdi> is on hold
            </Trans>
          ) : (
            <Trans>
              Calling <bdi>{name}</bdi>
            </Trans>
          )}
        </span>
      }
      end={
        <span className="look-work-time">
          {call.connectedAt ? <ConnectionTime since={call.connectedAt} /> : null}
          <VoiceWave connected={call.status === "connected"} />
        </span>
      }
    />
  );
}
