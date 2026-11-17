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

/** The agent whose «What it does for me» was asked for last, until its panel shows it. */
let accessViewRequest: { botId: string; at: number } | null = null;

/**
 * Second look: the agent's card of a member opens at its home, except after «What it does for
 * me», which opens it on the access view. The link may open the panel before the panel exists,
 * so the request waits here; the panel takes it once.
 */
export function koalaTakeAccessViewRequest(botId: string): boolean {
  const request = accessViewRequest;
  // A request is for the panel that the link opens now, not for one opened much later.
  if (!request || request.botId !== botId || Date.now() - request.at > 5000) return false;
  accessViewRequest = null;
  return true;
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
      onAccess={() => {
        accessViewRequest = { botId, at: Date.now() };
        window.dispatchEvent(new CustomEvent("koala-access:open-panel", { detail: botId }));
      }}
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
    <div data-koala-draft-frame>
      <section data-testid="koala-email-draft" data-koala-draft>
        {/* What it is, at the head of the card. */}
        <p data-koala-draft-head>
          <Mail aria-hidden="true" />
          <Trans>Draft, not sent</Trans>
        </p>
        {/* The text, in a box of the page's colour. */}
        <div data-koala-draft-text>
          <h3>{draft.subject}</h3>
          {draft.to.length ? (
            <p data-koala-draft-to>
              <Trans>To:</Trans> {draft.to.join(", ")}
            </p>
          ) : null}
          <p data-koala-draft-body>{draft.body}</p>
        </div>
        {/* Two capsules, equally wide. */}
        <div data-koala-draft-actions>
          <Button
            variant="outline"
            data-koala-press
            onClick={() => {
              setFailed(false);
              void Promise.resolve()
                .then(() => navigator.clipboard.writeText(`${draft.subject}\n\n${draft.body}`))
                .then(() => setCopied(true))
                .catch(() => setFailed(true));
            }}
          >
            <Copy aria-hidden="true" />
            {copied ? <Trans>Copied</Trans> : <Trans>Copy</Trans>}
          </Button>
          <a href={href} data-koala-press>
            <Mail aria-hidden="true" />
            <Trans>Open in mail</Trans>
          </a>
        </div>
        {failed ? (
          <p role="alert" data-koala-draft-alert>
            <Trans>Could not copy. Select the draft text and copy it.</Trans>
          </p>
        ) : null}
      </section>
      {emailBlocked ? (
        <p data-koala-draft-note>
          <Trans>{draft.botName} does not send email for you.</Trans>{" "}
          <button type="button" onClick={onAccess}>
            <Trans>What it does for me</Trans>
          </button>
        </p>
      ) : null}
    </div>
  );
}
