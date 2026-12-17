import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { ComputerStatus } from "@rakazo/contracts";
import { Button } from "@rakazo/ui-web";
import { ArrowDown, Square } from "lucide-react";
import { useReducer } from "react";
import { proxiedScreenCapability } from "../../../lib/computers/computer-screen";
import { commandPreview } from "./koala-command-preview";

export function CommandLab({
  computer,
  botId,
  url,
}: {
  computer: ComputerStatus;
  botId: string;
  url: string | null;
}) {
  if (
    !computer.commandPreviewLab ||
    !computer.computerId ||
    computer.botId !== botId ||
    computer.controlHolder !== "none" ||
    computer.busyBotName ||
    computer.takeoverRequested ||
    proxiedScreenCapability(url)?.policy !== "view"
  ) {
    return null;
  }
  return <CommandPreview key={`${botId}:${computer.computerId}`} />;
}

// This component has no reference to the frame, control request or input transport.
function CommandPreview() {
  const [state, dispatch] = useReducer(commandPreview, "ready");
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
