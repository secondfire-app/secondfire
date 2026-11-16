import { Trans } from "@lingui/react/macro";
import type { KoalaEmailDraft, MessageBlock } from "@rakazo/contracts";
import { Button } from "@rakazo/ui-web";
import { Copy, Mail } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useKoalaAccessAgent } from "./koala-access-data";

export function isKoalaEmailDraft(
  block: MessageBlock,
): block is Extract<MessageBlock, { kind: "text" }> & { koalaEmailDraft: KoalaEmailDraft } {
  return block.kind === "text" && Boolean(block.koalaEmailDraft);
}

export function useKoalaAccessPanelLink(open: (botId: string) => void) {
  const current = useRef(open);
  current.current = open;
  useEffect(() => {
    const listener = (event: Event) => {
      const botId: unknown = (event as CustomEvent).detail;
      if (typeof botId === "string" && botId) current.current(botId);
    };
    window.addEventListener("koala-access:open-panel", listener);
    return () => window.removeEventListener("koala-access:open-panel", listener);
  }, []);
}

export function KoalaEmailDraftCard({ draft, botId }: { draft: KoalaEmailDraft; botId: string }) {
  const agent = useKoalaAccessAgent(botId);
  const access = agent.data?.access;
  const emailBlocked =
    access?.level === "limited" &&
    (access.boundaries.mode === "respond" || !access.boundaries.email);
  return (
    <KoalaEmailDraftView
      draft={draft}
      emailBlocked={emailBlocked}
      onAccess={() =>
        window.dispatchEvent(new CustomEvent("koala-access:open-panel", { detail: botId }))
      }
    />
  );
}

export function KoalaEmailDraftView({
  draft,
  emailBlocked,
  onAccess,
}: {
  draft: KoalaEmailDraft;
  emailBlocked: boolean;
  onAccess: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const href = `mailto:${draft.to.map(encodeURIComponent).join(",")}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`;
  return (
    <section
      data-testid="koala-email-draft"
      className="w-full max-w-lg overflow-hidden rounded-[14px] border border-border bg-popover text-foreground"
    >
      <div className="space-y-3 p-4">
        <div>
          <h3 className="text-body font-semibold">{draft.subject}</h3>
          <p className="mt-1 text-body-sm text-muted-foreground">
            <Trans>Draft, not sent</Trans>
          </p>
        </div>
        {draft.to.length ? (
          <p className="break-words text-body-sm text-muted-foreground">{draft.to.join(", ")}</p>
        ) : null}
        <p className="max-h-52 overflow-auto whitespace-pre-wrap break-words text-body leading-relaxed">
          {draft.body}
        </p>
        <div className="flex flex-nowrap gap-2">
          <Button
            variant="outline"
            className="shrink-0 rounded-full"
            onClick={() => {
              setFailed(false);
              void Promise.resolve()
                .then(() => navigator.clipboard.writeText(`${draft.subject}\n\n${draft.body}`))
                .then(() => setCopied(true))
                .catch(() => setFailed(true));
            }}
          >
            <Copy size={14} />
            {copied ? <Trans>Copied</Trans> : <Trans>Copy</Trans>}
          </Button>
          <a
            href={href}
            className="inline-flex min-w-0 items-center gap-2 whitespace-nowrap rounded-full border border-border px-3 py-1.5 text-body-sm font-medium hover:bg-muted"
          >
            <Mail size={14} />
            <Trans>Open in mail</Trans>
          </a>
        </div>
        {failed ? (
          <p role="alert" className="text-body-sm text-muted-foreground">
            <Trans>Could not copy. Select the draft text and copy it.</Trans>
          </p>
        ) : null}
      </div>
      {emailBlocked ? (
        <div className="space-y-1 border-t border-border px-4 py-3 text-body-sm">
          <p className="text-muted-foreground">
            <Trans>{draft.botName} does not send email for you.</Trans>
          </p>
          <button type="button" onClick={onAccess} className="underline underline-offset-4">
            <Trans>What it does for me</Trans>
          </button>
        </div>
      ) : null}
    </section>
  );
}
