import { Trans, useLingui } from "@lingui/react/macro";
import type {
  KoalaPracticeActivityDto,
  KoalaPracticeRequestDto,
  KoalaRequestStatusName,
} from "@rakazo/contracts";
import { Button, toast } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useState } from "react";
import type { RpcClient } from "../../lib/query/rpc";
import type { PracticeChatTarget } from "./PracticeChat";
import { practiceChatKey } from "./PracticeChat";
import { PracticeLevelBadge } from "./practice-chat-level";
import { downloadPracticeFile, usePracticeTime } from "./practice-chat-util";

/** Koala fork, chat di pratica, blocco E: requests, documents and activity of the practice. */
const SIDE_MS = 15_000;

function useStatusLabel() {
  const { t } = useLingui();
  return (status: KoalaRequestStatusName) =>
    status === "open"
      ? t({ message: "Open", context: "request state" })
      : status === "waiting"
        ? t({ message: "Waiting", context: "request state" })
        : t({ message: "Done", context: "request state" });
}
const STATUS_STYLE: Record<KoalaRequestStatusName, string> = {
  open: "bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-100",
  waiting: "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100",
  done: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100",
};

export function PracticeRequests({ rpc, target }: { rpc: RpcClient; target: PracticeChatTarget }) {
  const { t } = useLingui();
  const list = useQuery({
    queryKey: practiceChatKey(target, "requests"),
    queryFn: () => rpc.practiceChat.requests(target),
    refetchInterval: SIDE_MS,
    retry: false,
  });
  const [title, setTitle] = useState("");
  const [pending, setPending] = useState(false);
  const run = (work: () => Promise<unknown>) => {
    setPending(true);
    void work()
      .then(() => list.refetch())
      .catch(() => toast.error(t`Could not update the request.`))
      .finally(() => setPending(false));
  };
  return (
    <section className="flex flex-col gap-3" aria-label={t`Requests`}>
      <h2 className="font-medium">
        <Trans>Requests</Trans>
      </h2>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const value = title.trim();
          if (!value) return;
          run(async () => {
            await rpc.practiceChat.openRequest({ ...target, title: value });
            setTitle("");
          });
        }}
      >
        <input
          className="min-w-0 flex-1 rounded-md border bg-background px-3 py-1.5 text-body-sm"
          value={title}
          maxLength={300}
          placeholder={t`New request, for example: send the bank statements`}
          aria-label={t`New request`}
          onChange={(event) => setTitle(event.target.value)}
        />
        <Button type="submit" size="sm" disabled={pending || !title.trim()}>
          <Trans>Ask</Trans>
        </Button>
      </form>
      {list.data?.requests.length ? (
        <ul className="flex flex-col gap-2">
          {list.data.requests.map((request) => (
            <li key={request.id}>
              <RequestRow
                request={request}
                disabled={pending}
                onStatus={(status) =>
                  run(() =>
                    rpc.practiceChat.setRequest({ ...target, requestId: request.id, status }),
                  )
                }
              />
            </li>
          ))}
        </ul>
      ) : list.data ? (
        <p className="text-body-sm text-muted-foreground">
          <Trans>No requests yet.</Trans>
        </p>
      ) : null}
    </section>
  );
}

function RequestRow({
  request,
  disabled,
  onStatus,
}: {
  request: KoalaPracticeRequestDto;
  disabled: boolean;
  onStatus: (status: KoalaRequestStatusName) => void;
}) {
  const { t } = useLingui();
  const label = useStatusLabel();
  const side = request.side === "consultant" ? t`the accountant` : t`the company`;
  return (
    <article className="flex flex-col gap-2 rounded-xl border p-3" aria-label={request.title}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-body-sm">{request.title}</p>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-label ${STATUS_STYLE[request.status]}`}
        >
          {label(request.status)}
        </span>
      </div>
      <p className="text-label text-muted-foreground">
        {t`Asked by ${request.createdByName} for ${side}`}
      </p>
      <fieldset className="flex gap-1">
        <legend className="sr-only">{t`State of the request`}</legend>
        {(["open", "waiting", "done"] as const).map((status) => (
          <button
            key={status}
            type="button"
            disabled={disabled || request.status === status}
            aria-pressed={request.status === status}
            className={`rounded-md border px-2 py-0.5 text-label ${request.status === status ? "bg-muted font-medium" : "hover:bg-muted"}`}
            onClick={() => onStatus(status)}
          >
            {label(status)}
          </button>
        ))}
      </fieldset>
    </article>
  );
}

export function PracticeDocuments({ rpc, target }: { rpc: RpcClient; target: PracticeChatTarget }) {
  const { t } = useLingui();
  const time = usePracticeTime();
  const list = useQuery({
    queryKey: practiceChatKey(target, "documents"),
    queryFn: () => rpc.practiceChat.documents(target),
    refetchInterval: SIDE_MS,
    retry: false,
  });
  const documents = (list.data?.documents ?? []).filter((source) => !source.revokedAt);
  return (
    <section className="flex flex-col gap-3" aria-label={t`Documents of the practice`}>
      <h2 className="font-medium">
        <Trans>Documents of the practice</Trans>
      </h2>
      {documents.length ? (
        <ul className="flex flex-col gap-2">
          {documents.map((source) => {
            const latest = source.versions.at(-1);
            if (!latest) return null;
            return (
              <li key={source.id} className="flex items-center gap-2 rounded-xl border p-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body-sm">{source.title}</p>
                  <p className="text-label text-muted-foreground">
                    {t`version ${latest.version}`} · {latest.broughtByName} ·{" "}
                    {time(latest.receivedAt)}
                  </p>
                  <PracticeLevelBadge level={latest.level} />
                </div>
                <button
                  type="button"
                  className="grid size-8 place-items-center rounded-full hover:bg-muted"
                  aria-label={t`Download ${source.title}`}
                  onClick={() =>
                    void downloadPracticeFile(rpc, target, latest.id).catch(() =>
                      toast.error(t`The document is not available.`),
                    )
                  }
                >
                  <Download size={16} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : list.data ? (
        <p className="text-body-sm text-muted-foreground">
          <Trans>No documents in the practice yet.</Trans>
        </p>
      ) : null}
    </section>
  );
}

function useActivityLine() {
  const { t } = useLingui();
  return (item: KoalaPracticeActivityDto) => {
    const who = item.who ?? t`Someone`;
    switch (item.kind) {
      case "document":
        return t`${who} shared «${item.label}»`;
      case "request.opened":
        return t`${who} opened the request: ${item.label}`;
      case "request.open":
        return t`${who} reopened: ${item.label}`;
      case "request.waiting":
        return t`${who} put on hold: ${item.label}`;
      case "request.done":
        return t`${who} marked as done: ${item.label}`;
      case "person.joined":
        return t`${item.label} joined the practice`;
      case "person.left":
        return t`${item.label} left the practice`;
      case "agent.answered":
        return t`${who} answered ${item.label}`;
      default:
        return item.label;
    }
  };
}

export function PracticeActivity({ rpc, target }: { rpc: RpcClient; target: PracticeChatTarget }) {
  const { t } = useLingui();
  const time = usePracticeTime();
  const line = useActivityLine();
  const list = useQuery({
    queryKey: practiceChatKey(target, "activity"),
    queryFn: () => rpc.practiceChat.activity(target),
    refetchInterval: SIDE_MS,
    retry: false,
  });
  return (
    <section className="flex flex-col gap-3" aria-label={t`Recent activity`}>
      <h2 className="font-medium">
        <Trans>Recent activity</Trans>
      </h2>
      {list.data?.activity.length ? (
        <ol className="flex flex-col gap-2 border-l pl-3">
          {list.data.activity.slice(0, 15).map((item) => (
            <li key={item.id} className="text-body-sm">
              <span>{line(item)}</span>{" "}
              <time className="text-label text-muted-foreground" dateTime={item.at}>
                {time(item.at)}
              </time>
            </li>
          ))}
        </ol>
      ) : list.data ? (
        <p className="text-body-sm text-muted-foreground">
          <Trans>Nothing yet.</Trans>
        </p>
      ) : null}
    </section>
  );
}
