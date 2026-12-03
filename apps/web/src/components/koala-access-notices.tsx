import { Trans, useLingui } from "@lingui/react/macro";
import type { KoalaAccessCompany } from "@rakazo/contracts";
import { guestAppointmentNoticeText } from "@rakazo/contracts";
import { Button } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useSpaceQueries } from "../lib/query/query";
import type { KoalaAccessClient } from "./koala-access-data";
import { useKoalaAccessActions, useKoalaAccessCompany } from "./koala-access-data";
import { useKoalaAccessMutation } from "./koala-access-ui";

type Notice = Awaited<ReturnType<KoalaAccessClient["notices"]>>[number];

/** Durable notices survive sign-out and reconnect; acknowledging one does not erase policy history. */
export function KoalaAccessNotices() {
  const queries = useSpaceQueries();
  const notices = useQuery(queries.koalaAccess.notices.queryOptions());
  const company = useKoalaAccessCompany();
  const { api, onChanged } = useKoalaAccessActions();
  const notice = notices.data?.[0];
  if (!company.data?.me.shared || !notice) return null;
  return (
    <div className="fixed right-4 bottom-20 z-40 w-[380px] max-w-[calc(100vw-2rem)] sm:bottom-5">
      <KoalaAccessNotice
        key={notice.noticeId}
        company={company.data}
        notice={notice}
        onDismiss={async (noticeId) => {
          await api.noticeRead({ noticeId });
          await onChanged();
        }}
      />
    </div>
  );
}

export function KoalaAccessNotice({
  notice,
  company,
  onDismiss,
}: {
  notice: Notice;
  company: KoalaAccessCompany;
  onDismiss: (id: string) => Promise<void>;
}) {
  const { t, i18n } = useLingui();
  const mutation = useKoalaAccessMutation();
  const readers =
    company.people
      .filter(
        (person) =>
          person.role === "owner" ||
          (notice.policy === "owner_and_admins" && person.role === "companyAdmin"),
      )
      .map((person) => person.name)
      .join(", ") || t`the owner`;
  const date = new Date(notice.createdAt).toLocaleString(i18n?.locale || "en", {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (
    <div
      role="status"
      data-testid="koala-access-notice"
      className="space-y-3 rounded-2xl border border-border bg-popover p-4 text-foreground shadow-lg"
    >
      <p className="text-body font-semibold">
        <Trans>The private chat rule changed</Trans>
      </p>
      <p className="text-body-sm leading-relaxed">
        {notice.policy === "nobody" ? (
          <Trans>Only the person who opened a private chat can read it.</Trans>
        ) : (
          <Trans>Private chats can also be read by {readers}.</Trans>
        )}
      </p>
      <p className="text-body-sm leading-relaxed text-muted-foreground">
        <Trans>
          If this adds readers, they can read only messages written after the change. Removing
          readers takes effect immediately.
        </Trans>
      </p>
      <p className="text-label text-muted-foreground">
        <Trans>
          Changed by {notice.changedByName} on {date}
        </Trans>
      </p>
      {mutation.error ? (
        <p role="alert" className="text-body-sm text-destructive">
          {mutation.error}
        </p>
      ) : null}
      <div className="flex justify-end">
        <Button
          variant="outline"
          className="rounded-full"
          disabled={mutation.busy}
          onClick={() => void mutation.run(() => onDismiss(notice.noticeId))}
        >
          <Trans>Got it</Trans>
        </Button>
      </div>
    </div>
  );
}

/** Persistent owner notice, also visible after reconnecting on another device. */
export function KoalaPracticeModelNotice() {
  const queries = useSpaceQueries();
  const state = useQuery(queries.models.organizationConnections.available.queryOptions());
  if (!state.data?.practiceModelNotice) return null;
  return (
    <p role="alert" className="border-b bg-muted px-4 py-2 text-body-sm">
      Una domanda nella chat del commercialista si è fermata senza addebiti. In Impostazioni,
      Modelli, scegli un collegamento aziendale disponibile per le pratiche.
    </p>
  );
}

export function KoalaWriterModelNotice() {
  const queries = useSpaceQueries();
  const status = useQuery({
    ...queries.koalaMemoryWriter.get.queryOptions(),
    refetchInterval: 60_000,
  });
  if (!status.data?.canManage || !status.data.stopped) return null;
  return (
    <p role="alert" className="border-b bg-muted px-4 py-2 text-body-sm">
      Lo scrittore della memoria è sospeso. In Impostazioni, Labs, verifica i permessi della chat e
      conferma il modello aziendale. La coda è conservata.
    </p>
  );
}

export function KoalaGuestAppointmentNotices() {
  const queries = useSpaceQueries();
  const notices = useQuery(
    queries.koalaAccess.guestAppointmentNotices.queryOptions({
      input: {},
      refetchInterval: 60_000,
    }),
  );
  const { api, onChanged } = useKoalaAccessActions();
  const mutation = useKoalaAccessMutation();
  const notice = notices.data?.[0];
  if (!notice) return null;
  return (
    <aside role="status" className="border-b bg-muted px-4 py-2 text-body-sm">
      <p>{guestAppointmentNoticeText(notice)}</p>
      {mutation.error && <p role="alert">{mutation.error}</p>}
      <Button
        variant="outline"
        disabled={mutation.busy}
        onClick={() =>
          void mutation.run(async () => {
            await api.guestAppointmentNoticeRead({ noticeId: notice.id });
            await onChanged();
          })
        }
      >
        Ho letto
      </Button>
    </aside>
  );
}
