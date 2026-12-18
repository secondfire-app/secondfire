import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { ComputerStatus } from "@rakazo/contracts";
import { Button } from "@rakazo/ui-web";
import { ArrowDown, Square } from "lucide-react";
import { useState } from "react";
import { proxiedScreenCapability } from "../../../lib/computers/computer-screen";
import type { PreviewSession } from "./koala-command-preview";
import { commandPreview, syncCommandPreview } from "./koala-command-preview";

// This component has no reference to the frame, control request or input transport.
export function CommandLab({
  active,
  computer,
  botId,
  url,
  hasControl,
  frameKey,
}: {
  active: boolean;
  computer: ComputerStatus | null;
  botId: string;
  url: string | null;
  hasControl: boolean;
  frameKey?: string;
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
  const current = syncCommandPreview(session, { botId, computerId, frameKey, inControl, visible });
  if (current !== session) {
    setSession(current);
  }
  if (!visible) {
    return null;
  }

  const dispatch = (event: "propose" | "stop") => {
    setSession((prev) => {
      const synced = syncCommandPreview(prev, { botId, computerId, frameKey, inControl, visible });
      const nextState = commandPreview(synced.state, event);
      return nextState === synced.state ? synced : { ...synced, state: nextState };
    });
  };
  const { state } = current;
  return (
    <div
      data-command-preview={state}
      className="flex items-center justify-between gap-3 border-b border-sidebar-border px-3 py-2"
    >
      <div role="status" className="flex min-h-12 flex-col justify-center text-body font-medium">
        {state === "proposed" ? (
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
        <Button type="button" size="xl" variant="secondary" onClick={() => dispatch("propose")}>
          <ArrowDown aria-hidden data-icon="inline-start" />
          <Trans>Scroll down</Trans>
        </Button>
      ) : state === "proposed" ? (
        <Button type="button" size="xl" variant="secondary" onClick={() => dispatch("stop")}>
          <Square aria-hidden data-icon="inline-start" />
          {t({ message: "Stop", context: "computer command preview" })}
        </Button>
      ) : null}
    </div>
  );
}
