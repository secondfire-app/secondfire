import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { PreviewEvent, PreviewSession } from "@rakazo/chat-ui/command-preview";
import { commandPreview, syncCommandPreview } from "@rakazo/chat-ui/command-preview";
import type { ComputerStatus } from "@rakazo/contracts";
import { Button } from "@rakazo/ui-web";
import { ArrowDown, Check, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { proxiedScreenCapability } from "../../../lib/computers/computer-screen";

// This component has no reference to the frame, control request or input transport.
export function CommandLab({
  active,
  computer,
  botId,
  url,
  hasControl,
  frameKey,
  onConfirm,
}: {
  active: boolean;
  computer: ComputerStatus | null;
  botId: string;
  url: string | null;
  hasControl: boolean;
  frameKey?: string;
  onConfirm?: (signal: AbortSignal) => Promise<void>;
}) {
  const computerId = computer && computer.botId === botId ? (computer.computerId ?? null) : null;
  const inControl =
    hasControl ||
    Boolean(computer && computer.botId === botId && computer.controlHolder !== "none") ||
    proxiedScreenCapability(url)?.policy === "control";
  const visible =
    active &&
    Boolean(computer?.commandPreviewLab) &&
    Boolean(computerId) &&
    computer?.controlHolder === "none" &&
    !computer.busyBotName &&
    !computer.takeoverRequested &&
    proxiedScreenCapability(url)?.policy === "view";
  const [session, setSession] = useState<PreviewSession>(() => ({
    botId,
    computerId,
    frameKey,
    state: "ready",
  }));
  const abortRef = useRef<AbortController | null>(null);
  const current = syncCommandPreview(session, { botId, computerId, frameKey, inControl, visible });
  if (current !== session) {
    setSession(current);
  }
  useEffect(() => {
    if (current.state !== "running" && abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, [current.state]);
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);
  if (!visible) {
    return null;
  }

  const dispatch = (event: PreviewEvent) => {
    setSession((prev) => {
      const synced = syncCommandPreview(prev, { botId, computerId, frameKey, inControl, visible });
      const nextState = commandPreview(synced.state, event);
      return nextState === synced.state ? synced : { ...synced, state: nextState };
    });
  };
  const stop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    dispatch("stop");
  };
  const confirm = () => {
    if (!onConfirm || current.state !== "proposed") return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    dispatch("confirm");
    void onConfirm(controller.signal)
      .catch(() => undefined)
      .finally(() => {
        if (abortRef.current === controller) {
          abortRef.current = null;
          dispatch("complete");
        }
      });
  };
  const { state } = current;
  return (
    <div
      data-command-preview={state}
      className="flex items-center justify-between gap-3 border-b border-sidebar-border px-3 py-2"
    >
      <div role="status" className="flex min-h-12 flex-col justify-center text-body font-medium">
        {state === "proposed" || state === "running" ? (
          <>
            <div className="text-label text-muted-foreground">
              <Trans>Proposed action</Trans>
            </div>
            <Trans>Scroll down one screen</Trans>
          </>
        ) : state === "stopped" ? (
          <Trans>Proposal cancelled</Trans>
        ) : (
          <Trans>Test command</Trans>
        )}
      </div>
      {state === "ready" ? (
        <Button
          type="button"
          size="xl"
          variant="secondary"
          data-command-action="propose"
          onClick={() => dispatch("propose")}
        >
          <ArrowDown aria-hidden data-icon="inline-start" />
          <Trans>Scroll down</Trans>
        </Button>
      ) : state === "proposed" || state === "running" ? (
        <div className="flex items-center gap-2">
          {state === "proposed" && onConfirm ? (
            <Button
              type="button"
              size="xl"
              variant="default"
              data-command-action="confirm"
              onClick={confirm}
            >
              <Check aria-hidden data-icon="inline-start" />
              {t({ message: "Confirm", context: "computer command preview" })}
            </Button>
          ) : null}
          <Button
            type="button"
            size="xl"
            variant="secondary"
            data-command-action="stop"
            onClick={stop}
          >
            <Square aria-hidden data-icon="inline-start" />
            {t({ message: "Stop", context: "computer command preview" })}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
