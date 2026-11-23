import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { Eye } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { KoalaAccessDialog } from "../../components/koala-access-ui";
import { useSpaceQueries } from "../../lib/query/query";
import { useKoalaKeyboardOpen } from "./koala-chat-viewport";
import { KoalaOfficinaGate } from "./koala-officina-gate";

/** The switches can change while a chat is open: the notice follows them within a minute. */
const REFRESH_MS = 60 * 1000;

/**
 * Koala fork, correction of the owner (22/11/2026): «occupano un sacco di spazio dello schermo
 * quelle frasi». The two lines above the writing field («Johnny legge questa chat per trovare
 * errori», «Johnny segue questa chat…») took four rows on a phone. Now there is one small capsule
 * on one row, aligned with the field, that never wraps: «Johnny legge e segue questa chat», or
 * only what applies. A tap opens a small sheet with the full explanations.
 *
 * It is the notice that the chat is read: it is always there while a switch is on and cannot be
 * dismissed. Only the sheet closes.
 *
 * Spazi con la tastiera aperta (22/11/2026): with the phone's keyboard up every row above the
 * field is taken from the messages. The capsule then becomes an eye inside the field's row, at
 * the end of the text, with no row of its own; a tap opens the same sheet. Who writes still
 * sees that Johnny reads. With the keyboard down the capsule is as it was.
 *
 * Officina (23/11/2026): the capsule now speaks only of the experimental reading. A chat Johnny
 * follows is a table and has no capsule and no eye: see below.
 */
export function KoalaJohnnyChatNotice({ threadId }: { threadId: string | undefined }) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const review = useQuery({
    ...queries.koalaJohnnyReview.get.queryOptions(),
    retry: false,
    refetchInterval: REFRESH_MS,
    refetchOnWindowFocus: true,
  });
  const follow = useQuery(
    queries.koalaJohnnyFollow.get.queryOptions({
      input: { threadId: threadId ?? "" },
      enabled: Boolean(threadId),
      retry: false,
      refetchInterval: REFRESH_MS,
      refetchOnWindowFocus: true,
    }),
  );
  const [open, setOpen] = useState(false);
  // The eye's place is in the composer, which is drawn beside this notice, not inside it: it is
  // found from here, and found again when the chat (and with it the composer) changes.
  const keyboard = useKoalaKeyboardOpen();
  const holder = useRef<HTMLDivElement>(null);
  const [sign, setSign] = useState<Element | null>(null);
  useLayoutEffect(() => {
    const slot = keyboard
      ? (holder.current
          ?.closest("[data-koala-chat-composer]")
          ?.querySelector("[data-koala-composer-sign-slot]") ?? null)
      : null;
    setSign((before) => (before === slot ? before : slot));
  });
  const reads = review.data?.enabled === true;
  const follows = Boolean(threadId) && follow.data?.follows === true;
  // Koala fork, Officina (23/11/2026), rule of the owner: «dentro la chat nessuna riga fissa».
  // A chat Johnny follows is a table: it is told apart by its place in the sidebar and by its
  // two koalas, and the person is told once that Johnny reads it («Ho capito»). So here there
  // is no capsule and no eye, only that sheet. The notice of the experimental reading stays as
  // it was in every other chat.
  if (follows && threadId) return <KoalaOfficinaGate key={threadId} threadId={threadId} />;
  if (!reads) return null;
  const label = t`Johnny reads this chat`;
  const compact = sign?.isConnected ? sign : null;
  return (
    <div
      ref={holder}
      data-testid="koala-johnny-chat-notice"
      data-koala-johnny-notice={compact ? "sign" : "capsule"}
      className={compact ? "contents" : "pointer-events-none flex justify-center px-4 pb-1.5"}
    >
      {compact
        ? createPortal(
            <button
              type="button"
              data-testid="koala-johnny-chat-sign"
              data-koala-johnny-sign=""
              aria-haspopup="dialog"
              aria-label={label}
              onClick={() => setOpen(true)}
            >
              <Eye aria-hidden size={18} strokeWidth={1.75} />
            </button>,
            compact,
          )
        : null}
      <button
        hidden={Boolean(compact)}
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        // One row at every width: the text never wraps, and on a very narrow screen it is cut
        // with an ellipsis inside the capsule. The finger's target is taller than the drawing.
        className="pointer-events-auto relative inline-flex h-6 max-w-full items-center gap-1.5 rounded-full border border-border/60 bg-background/90 px-2.5 text-caption text-muted-foreground shadow-sm backdrop-blur transition-[transform,opacity] duration-[120ms] before:absolute before:inset-x-0 before:-inset-y-2.5 before:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:scale-[0.97] active:opacity-85 motion-reduce:transition-none"
      >
        <Eye aria-hidden size={12} strokeWidth={1.75} className="shrink-0" />
        {/* A line as tall as the capsule: «g» and «q» keep their tails inside the cut. */}
        <span className="min-w-0 truncate whitespace-nowrap leading-6">{label}</span>
      </button>
      {open ? (
        <KoalaAccessDialog title={t`Johnny in this chat`} onClose={() => setOpen(false)}>
          <div className="space-y-4" data-testid="koala-johnny-chat-notice-sheet">
            <section className="space-y-1">
              <h3 className="text-body font-medium">
                <Trans>Johnny (technical support) reads this chat to find errors</Trans>
              </h3>
              <p className="text-body-sm text-muted-foreground">
                <Trans>
                  Johnny, Koala's technical support, reads every chat of this space, private ones
                  too, in read only, and once a day looks for errors. While it is on, every chat
                  says so.
                </Trans>
              </p>
            </section>
          </div>
        </KoalaAccessDialog>
      ) : null}
    </div>
  );
}
