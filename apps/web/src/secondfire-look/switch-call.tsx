import { Trans } from "@lingui/react/macro";
import { spaceLabel } from "@secondfire/secondfire-brand/look";
import { useLayoutEffect, useState } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import {
  activeCallId,
  endCall,
  isLeavingSession,
  waitForCallClose,
} from "../lib/calls/call-session";
import { newLookShown } from "./look-shown";

type Decision = (leave: boolean) => void;

let ask: ((decide: Decision) => void) | undefined;

/** A switch may come from the frame, the chats or an organization menu. */
export async function canLeaveCall(): Promise<boolean> {
  if (!ask) return true;
  const id = activeCallId();
  if (id === null) return true;
  const show = ask;
  const confirmed = await new Promise<boolean>(show);
  if (!confirmed || show !== ask || isLeavingSession()) return false;
  // Never apply confirmation for an earlier call to a later one.
  if (activeCallId() !== id) return activeCallId() === null;
  endCall();
  // Some switches load a new document. Give the original Space's client time to close the call.
  await waitForCallClose();
  return show === ask && !isLeavingSession() && activeCallId() === null;
}

export function SwitchCall() {
  const [decide, setDecide] = useState<Decision>();
  useLayoutEffect(() => {
    let pending: Decision | undefined;
    ask = (next) => {
      pending?.(false);
      pending = next;
      setDecide(() => next);
    };
    return () => {
      ask = undefined;
      pending?.(false);
    };
  }, []);
  if (!decide) return null;
  const look = newLookShown();
  const finish = (leave: boolean) => {
    setDecide(undefined);
    decide(leave);
  };
  return (
    <ConfirmDialog
      title={
        look ? (
          <Trans>End the call and switch {spaceLabel}s?</Trans>
        ) : (
          <Trans>End the call before switching?</Trans>
        )
      }
      confirmLabel={
        look ? <Trans>Hang up and switch {spaceLabel}s</Trans> : <Trans>Hang up and switch</Trans>
      }
      onConfirm={() => finish(true)}
      onCancel={() => finish(false)}
    />
  );
}
