import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { KoalaAccessDialog } from "../../components/koala-access-ui";
import { useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";
import { KoalaJohnnyKoala, KoalaTableSentence } from "./koala-officina-parts";

/**
 * Koala fork, Officina (23/11/2026): who writes in a table must know that Johnny reads it. The
 * capsule above the field said so all the time; the owner wants nothing fixed in the chat. Now
 * a person is told once: the first time they open a table a sheet says it, with «Ho capito».
 * The confirmation is kept on the server, for the person and the table, so it never comes back,
 * on another phone either. Until then the person reads the table and cannot write in it: the
 * server refuses the message, and a touch on the writing field brings this sheet back.
 */
export function KoalaOfficinaGate({ threadId }: { threadId: string }) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const client = useQueryClient();
  const chat = useQuery(
    queries.koalaOfficina.chat.queryOptions({ input: { threadId }, retry: false, staleTime: 0 }),
  );
  const [closed, setClosed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const waiting = chat.data?.table === true && !chat.data.acknowledged;
  useEffect(() => {
    if (!waiting) return;
    const touched = (event: FocusEvent) => {
      const field = event.target;
      if (!(field instanceof HTMLElement) || !field.closest("[data-koala-chat-composer]")) return;
      if (!field.matches("textarea, input, [contenteditable]")) return;
      field.blur();
      setClosed(false);
    };
    document.addEventListener("focusin", touched);
    return () => document.removeEventListener("focusin", touched);
  }, [waiting]);
  if (!waiting || closed) return null;
  const confirm = () => {
    setBusy(true);
    setError(null);
    void rpc.koalaOfficina
      .acknowledge({ threadId })
      .then((saved) => {
        client.setQueryData(queries.koalaOfficina.chat.queryKey({ input: { threadId } }), saved);
        return client.invalidateQueries({ queryKey: queries.koalaOfficina.overview.key() });
      })
      .catch(() => setError(t`Could not save. Try again.`))
      .finally(() => setBusy(false));
  };
  return (
    <KoalaAccessDialog
      title={t`Before you write`}
      onClose={() => setClosed(true)}
      busy={busy}
      error={error}
      footer={
        <Button data-testid="koala-officina-understood" disabled={busy} onClick={confirm}>
          <Trans>I understand</Trans>
        </Button>
      }
    >
      <div data-koala-officina-gate="" data-testid="koala-officina-gate">
        <KoalaJohnnyKoala size={48} />
        <p>
          <KoalaTableSentence />
        </p>
      </div>
    </KoalaAccessDialog>
  );
}
