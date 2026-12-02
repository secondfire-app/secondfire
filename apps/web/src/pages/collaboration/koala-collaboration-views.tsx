import { Trans, useLingui } from "@lingui/react/macro";
import type {
  KoalaAgentDto,
  KoalaAppearance,
  KoalaLessonDto,
  KoalaOutcomeDto,
  KoalaPendingRequestDto,
  KoalaProcedureVersionDto,
  KoalaWorkEventDto,
} from "@rakazo/contracts";
import { BotAvatar, Button } from "@rakazo/ui-web";
import { koalaLineDiff } from "./koala-line-diff";

/**
 * Koala fork, memoria fase 5: the collaboration screens, drawn from what the API returns. They
 * hold no state of their own beyond what is open; the page passes the data and the actions.
 */
export type KoalaCollaborationTab = "requests" | "procedures" | "lessons" | "outcomes" | "events";

function useWhen() {
  const { i18n } = useLingui();
  return (iso: string) =>
    new Intl.DateTimeFormat(i18n.locale, { dateStyle: "medium", timeStyle: "short" }).format(
      new Date(iso),
    );
}

function Agent({ agent, size = 32 }: { agent: KoalaAgentDto | null; size?: number }) {
  if (!agent) return null;
  return (
    <span data-testid="koala-agent" className="shrink-0" title={agent.name}>
      <BotAvatar
        color={agent.color}
        identity={agent.id}
        koalaAppearance={(agent.koalaAppearance ?? undefined) as KoalaAppearance | undefined}
        size={size}
      />
    </span>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed p-4 text-muted-foreground text-body-sm">
      {children}
    </p>
  );
}

function Badge({
  children,
  tone = "neutral",
}: {
  children: React.ReactNode;
  tone?: "neutral" | "warn" | "ok";
}) {
  const colors =
    tone === "warn"
      ? "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200"
      : tone === "ok"
        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
        : "border-border text-muted-foreground";
  return (
    <span className={`shrink-0 rounded-full border px-2 py-0.5 text-label ${colors}`}>
      {children}
    </span>
  );
}

export function KoalaCollaborationTabs({
  tab,
  onTab,
  showEvents,
  counts,
}: {
  tab: KoalaCollaborationTab;
  onTab: (tab: KoalaCollaborationTab) => void;
  showEvents: boolean;
  counts: Partial<Record<KoalaCollaborationTab, number>>;
}) {
  const { t } = useLingui();
  const tabs: Array<[KoalaCollaborationTab, string]> = [
    ["requests", t`Requests`],
    ["procedures", t`Procedures`],
    ["lessons", t`Lessons`],
    ["outcomes", t`Outcomes`],
    ...(showEvents ? ([["events", t`Event log`]] as Array<[KoalaCollaborationTab, string]>) : []),
  ];
  return (
    <nav aria-label={t`Approvals`} className="flex flex-wrap gap-1.5">
      {tabs.map(([id, label]) => (
        <button
          key={id}
          type="button"
          aria-current={tab === id ? "page" : undefined}
          onClick={() => onTab(id)}
          className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-body-sm ${tab === id ? "border-foreground bg-foreground text-background" : "hover:bg-accent"}`}
        >
          {label}
          {counts[id] ? (
            <span
              className={`rounded-full px-1.5 text-label ${tab === id ? "bg-background text-foreground" : "bg-accent"}`}
            >
              {counts[id]}
            </span>
          ) : null}
        </button>
      ))}
    </nav>
  );
}

/**
 * What an agent wants to do, in plain words: never the tool's technical name, which stays in the
 * details. Grouped by what the tool does, so an unknown one still reads as a request.
 */
export function useKoalaActionPhrase() {
  const { t } = useLingui();
  return (kind: string): string => {
    const k = kind.toLowerCase();
    if (k === "send_email" || (/(mail|gmail|outlook)/.test(k) && /(send|reply|forward)/.test(k)))
      return t`wants to send an email`;
    if (k === "skill_create") return t`wants to create a procedure`;
    if (k === "skill_update") return t`wants to change a procedure`;
    if (k === "skill_delete") return t`wants to remove a procedure`;
    if (
      k === "message_user" ||
      (/(message|whatsapp|telegram|slack|sms)/.test(k) && /(send|reply|post)/.test(k))
    )
      return t`wants to send a message`;
    if (/(calendar|event)/.test(k)) return t`wants to change the calendar`;
    if (/(purchase|payment|paid|pay_)/.test(k)) return t`wants to make a payment`;
    if (/(update_bot|instruction)/.test(k)) return t`wants to change its instructions`;
    if (/(routine|schedule)/.test(k)) return t`wants to schedule some work`;
    if (/(remember|memory)/.test(k)) return t`wants to save something to memory`;
    if (/(delete|remove|archive|forget)/.test(k)) return t`wants to delete something`;
    if (/(image)/.test(k)) return t`wants to create an image`;
    if (/(video)/.test(k)) return t`wants to create a video`;
    if (/(write_file|save_page|attach_file|upload|file|drive)/.test(k))
      return t`wants to save a file`;
    if (/(web_fetch|browser)/.test(k)) return t`wants to open a web page`;
    if (/(shell|computer|launch_app|open_path)/.test(k)) return t`wants to use the computer`;
    return t`wants to do something that needs your permission`;
  };
}

/** The technical name, folded away: for whoever needs to know which tool exactly. */
function TechnicalDetail({ name }: { name: string }) {
  return (
    <details className="text-muted-foreground text-label">
      <summary className="cursor-pointer select-none">
        <Trans>Details</Trans>
      </summary>
      <p className="mt-1 [overflow-wrap:anywhere]">
        <Trans>Technical name:</Trans> <code>{name}</code>
      </p>
    </details>
  );
}

export function KoalaPendingRequestsView({
  requests,
  busy,
  onAnswer,
}: {
  requests: KoalaPendingRequestDto[];
  busy?: string | null;
  onAnswer: (request: KoalaPendingRequestDto, decision: "allow" | "deny") => void;
}) {
  const { t } = useLingui();
  const when = useWhen();
  const action = useKoalaActionPhrase();
  const replyLine = (code: string) =>
    t`From email or WhatsApp, reply «sì ${code}» or «no ${code}».`;
  if (!requests.length)
    return (
      <Empty>
        <Trans>No request is waiting for your answer.</Trans>
      </Empty>
    );
  return (
    <ul className="flex flex-col gap-3" aria-label={t`Requests waiting for you`}>
      {requests.map((request) => (
        <li
          key={request.id}
          className="flex flex-col gap-3 rounded-xl border p-4"
          data-testid="koala-pending-request"
        >
          <div className="flex items-start gap-3">
            <Agent agent={request.agent} />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="font-medium [overflow-wrap:anywhere]">{request.title}</p>
              <p className="text-muted-foreground text-body-sm">
                {request.agent ? request.agent.name : t`An agent`} {action(request.kind)} ·{" "}
                {when(request.createdAt)}
              </p>
              {request.expiresAt ? (
                <p className="text-body-sm">
                  <Badge tone="warn">
                    <Trans>Ends {when(request.expiresAt)}</Trans>
                  </Badge>
                </p>
              ) : null}
            </div>
          </div>
          {request.code ? (
            <p className="text-muted-foreground text-label">{replyLine(request.code)}</p>
          ) : null}
          <TechnicalDetail name={request.kind} />
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy === request.id} onClick={() => onAnswer(request, "allow")}>
              <Trans>Approve</Trans>
            </Button>
            <Button
              variant="outline"
              disabled={busy === request.id}
              onClick={() => onAnswer(request, "deny")}
            >
              <Trans>Deny</Trans>
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function useOriginLabel() {
  const { t } = useLingui();
  return (version: KoalaProcedureVersionDto) =>
    version.origin === "agent"
      ? t`Proposed by an agent`
      : version.origin === "system"
        ? t`Already there`
        : version.byName
          ? t`Proposed by ${version.byName}`
          : t`Proposed by a person`;
}

function Diff({ before, after }: { before: string; after: string }) {
  const { t } = useLingui();
  const lines = koalaLineDiff(before, after);
  return (
    <fieldset className="min-w-0" aria-label={t`Differences between the versions`}>
      <pre className="max-h-72 overflow-auto rounded-lg border bg-muted/40 p-3 font-mono text-label leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
        {lines.map((line, index) => (
          <div
            key={index}
            className={
              line.kind === "added"
                ? "bg-emerald-500/15 text-emerald-900 dark:text-emerald-100"
                : line.kind === "removed"
                  ? "bg-red-500/15 text-red-900 line-through decoration-red-500/60 dark:text-red-100"
                  : "text-muted-foreground"
            }
          >
            {line.kind === "added" ? "+ " : line.kind === "removed" ? "− " : "  "}
            {line.text || " "}
          </div>
        ))}
      </pre>
    </fieldset>
  );
}

function versionLabel(version: KoalaProcedureVersionDto) {
  return `v${version.version}`;
}

export function KoalaProcedureHistory({
  versions,
  canDecide,
  busy,
  onRestore,
}: {
  versions: KoalaProcedureVersionDto[];
  canDecide: boolean;
  busy?: string | null;
  onRestore: (version: KoalaProcedureVersionDto) => void;
}) {
  const { t } = useLingui();
  const when = useWhen();
  const status = (version: KoalaProcedureVersionDto) =>
    version.status === "active"
      ? t`Active`
      : version.status === "proposed"
        ? t`Proposed`
        : version.status === "rejected"
          ? t`Rejected`
          : version.status === "retired"
            ? t`Removed`
            : t`Replaced`;
  return (
    <ol className="flex flex-col gap-2" aria-label={t`Versions`}>
      {versions.map((version) => (
        <li
          key={version.id}
          className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-body-sm"
        >
          <span className="font-medium">{versionLabel(version)}</span>
          <Badge tone={version.status === "active" ? "ok" : "neutral"}>{status(version)}</Badge>
          <span className="w-full min-w-0 text-muted-foreground [overflow-wrap:anywhere] sm:w-auto sm:flex-1">
            {version.approvedAtInstallation
              ? t`Approved at installation`
              : version.approverName
                ? t`Approved by ${version.approverName}, ${when(version.decidedAt ?? version.createdAt)}`
                : when(version.createdAt)}
          </span>
          {canDecide &&
          !version.attachmentsUnrecorded &&
          version.status === "superseded" &&
          version.change !== "delete" ? (
            <Button
              size="xs"
              variant="outline"
              disabled={busy === version.id}
              onClick={() => onRestore(version)}
            >
              <Trans>Go back to this version</Trans>
            </Button>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

export function KoalaProcedureProposalsView({
  proposals,
  busy,
  history,
  onDecide,
  onHistory,
  onRestore,
}: {
  proposals: Array<{
    proposal: KoalaProcedureVersionDto;
    active: KoalaProcedureVersionDto | null;
    canDecide: boolean;
  }>;
  busy?: string | null;
  history: Record<string, KoalaProcedureVersionDto[] | undefined>;
  onDecide: (proposal: KoalaProcedureVersionDto, approve: boolean) => void;
  onHistory: (lineageId: string) => void;
  onRestore: (version: KoalaProcedureVersionDto) => void;
}) {
  const { t } = useLingui();
  const origin = useOriginLabel();
  if (!proposals.length)
    return (
      <Empty>
        <Trans>No procedure change is waiting.</Trans>
      </Empty>
    );
  return (
    <ul className="flex flex-col gap-4" aria-label={t`Proposed procedures`}>
      {proposals.map(({ proposal, active, canDecide }) => (
        <li
          key={proposal.id}
          className="flex flex-col gap-3 rounded-xl border p-4"
          data-testid="koala-procedure-proposal"
        >
          <header className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="font-medium [overflow-wrap:anywhere]">/{proposal.name}</h3>
              <p className="text-muted-foreground text-body-sm">
                {proposal.change === "create"
                  ? t`New procedure`
                  : proposal.change === "delete"
                    ? t`Removal`
                    : active
                      ? t`Change of ${versionLabel(active)}`
                      : t`Change`}{" "}
                · {origin(proposal)}
              </p>
            </div>
            <Badge tone="warn">
              <Trans>Waiting</Trans>
            </Badge>
          </header>
          {proposal.change === "delete" ? (
            <p className="text-body-sm">
              <Trans>The procedure would be removed. Its versions stay in the history.</Trans>
            </p>
          ) : (
            <Diff before={active?.content ?? ""} after={proposal.content} />
          )}
          {Array.from(
            new Set([...Object.keys(active?.files ?? {}), ...Object.keys(proposal.files ?? {})]),
          )
            .sort()
            .map((path) =>
              active?.files?.[path] === proposal.files?.[path] ? null : (
                <details key={path} className="min-w-0">
                  <summary className="cursor-pointer [overflow-wrap:anywhere]">{path}</summary>
                  <Diff before={active?.files?.[path] ?? ""} after={proposal.files?.[path] ?? ""} />
                </details>
              ),
            )}
          <div className="flex flex-wrap gap-2">
            {canDecide ? (
              <>
                <Button disabled={busy === proposal.id} onClick={() => onDecide(proposal, true)}>
                  <Trans>Approve</Trans>
                </Button>
                <Button
                  variant="outline"
                  disabled={busy === proposal.id}
                  onClick={() => onDecide(proposal, false)}
                >
                  <Trans>Reject</Trans>
                </Button>
              </>
            ) : (
              <p className="text-muted-foreground text-body-sm">
                <Trans>The owner or an administrator decides.</Trans>
              </p>
            )}
            {proposal.skillId ? (
              <Button variant="ghost" onClick={() => onHistory(proposal.lineageId)}>
                {history[proposal.lineageId] ? (
                  <Trans>Hide versions</Trans>
                ) : (
                  <Trans>Versions</Trans>
                )}
              </Button>
            ) : null}
          </div>
          {history[proposal.lineageId] ? (
            <KoalaProcedureHistory
              versions={history[proposal.lineageId]!}
              canDecide={canDecide}
              busy={busy}
              onRestore={onRestore}
            />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function usePrivacyReason() {
  const { t } = useLingui();
  const labels: Record<string, string> = {
    "nome-cliente": t`a client's name`,
    "titolo-pratica": t`a practice's title`,
    "nome-persona": t`a person's name`,
    "dato-di-pratica": t`a value from a practice`,
    "titolo-fonte": t`a source's title`,
    email: t`an email address`,
    telefono: t`a phone number`,
    iban: t`an IBAN`,
    "codice-fiscale": t`a tax code`,
    "partita-iva": t`a VAT number`,
    importo: t`an amount`,
    data: t`a date`,
    "indirizzo-web": t`a web address`,
    citazione: t`a citation`,
  };
  return (codes: string[]) => codes.map((code) => labels[code] ?? code).join(", ");
}

export function KoalaLessonsView({
  lessons,
  busy,
  onConfirm,
  onReject,
}: {
  lessons: KoalaLessonDto[];
  busy?: string | null;
  onConfirm: (lesson: KoalaLessonDto) => void;
  onReject: (lesson: KoalaLessonDto) => void;
}) {
  const { t } = useLingui();
  const privacy = usePrivacyReason();
  const shown = lessons.filter(
    (lesson) => lesson.status === "proposed" || lesson.status === "active",
  );
  if (!shown.length)
    return (
      <Empty>
        <Trans>No lesson proposed yet.</Trans>
      </Empty>
    );
  return (
    <ul className="flex flex-col gap-3" aria-label={t`Lessons`}>
      {shown.map((lesson) => {
        const blocked =
          lesson.status === "proposed" &&
          (lesson.privacy === "client_data" || lesson.examPassed === false);
        return (
          <li
            key={lesson.id}
            className="flex flex-col gap-2 rounded-xl border p-4"
            data-testid="koala-lesson"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="min-w-0 flex-1 [overflow-wrap:anywhere]">{lesson.content}</p>
              <Badge tone={lesson.status === "active" ? "ok" : blocked ? "warn" : "neutral"}>
                {lesson.status === "active" ? t`Active` : blocked ? t`Blocked` : t`Proposed`}
              </Badge>
            </div>
            <p className="text-muted-foreground text-body-sm">
              {lesson.scope === "common" ? t`For every agent` : t`Only for its practice`}
              {lesson.fromCheck ? ` · ${t`From «Correct and remember»`}` : ""}
            </p>
            {blocked ? (
              <p className="rounded-lg bg-amber-500/10 p-2 text-body-sm" role="note">
                {lesson.privacy === "client_data" && lesson.scope === "common"
                  ? t`It carries ${privacy(lesson.privacyReasons)}: it cannot hold for everyone.`
                  : (lesson.examReason ?? t`It did not pass the exam.`)}
              </p>
            ) : null}
            {lesson.status === "proposed" ? (
              <div className="flex flex-wrap gap-2">
                <Button disabled={busy === lesson.id} onClick={() => onConfirm(lesson)}>
                  <Trans>Confirm</Trans>
                </Button>
                <Button
                  variant="outline"
                  disabled={busy === lesson.id}
                  onClick={() => onReject(lesson)}
                >
                  <Trans>Reject</Trans>
                </Button>
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export function KoalaOutcomesView({
  outcomes,
  busy,
  onDecide,
}: {
  outcomes: KoalaOutcomeDto[];
  busy?: string | null;
  onDecide: (outcome: KoalaOutcomeDto, approve: boolean) => void;
}) {
  const { t } = useLingui();
  const when = useWhen();
  if (!outcomes.length)
    return (
      <Empty>
        <Trans>No important outcome to approve.</Trans>
      </Empty>
    );
  const status = (outcome: KoalaOutcomeDto) =>
    outcome.status === "proposed"
      ? t`To approve`
      : outcome.status === "approved"
        ? t`Approved, not sent yet`
        : outcome.status === "rejected"
          ? t`Rejected`
          : t`Sent`;
  return (
    <ul className="flex flex-col gap-3" aria-label={t`Important outcomes`}>
      {outcomes.map((outcome) => (
        <li
          key={outcome.id}
          className="flex flex-col gap-3 rounded-xl border p-4"
          data-testid="koala-outcome"
        >
          <div className="flex items-start gap-3">
            <Agent agent={outcome.agent} />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="font-medium [overflow-wrap:anywhere]">
                {outcome.kind === "practice_email"
                  ? t`Email with an attachment`
                  : (outcome.documentName ?? t`Document for the client`)}
              </p>
              <p className="text-muted-foreground text-body-sm [overflow-wrap:anywhere]">
                {outcome.practiceTitle ?? t`Practice`} ·{" "}
                {when(outcome.deliveredAt ?? outcome.createdAt)}
              </p>
            </div>
            <Badge
              tone={
                outcome.status === "proposed"
                  ? "warn"
                  : outcome.status === "delivered"
                    ? "ok"
                    : "neutral"
              }
            >
              {status(outcome)}
            </Badge>
          </div>
          {outcome.status === "proposed" ? (
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy === outcome.id} onClick={() => onDecide(outcome, true)}>
                <Trans>Approve</Trans>
              </Button>
              <Button
                variant="outline"
                disabled={busy === outcome.id}
                onClick={() => onDecide(outcome, false)}
              >
                <Trans>Reject</Trans>
              </Button>
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function useEventLabel() {
  const { t } = useLingui();
  const labels: Record<string, string> = {
    "job.queued": t`Work queued`,
    "job.running": t`Work started`,
    "job.waiting_input": t`Work waiting for an answer`,
    "job.completed": t`Work done`,
    "job.failed": t`Work failed`,
    "job.cancelled": t`Work stopped`,
    "approval.requested": t`Approval asked`,
    "approval.approved": t`Approved`,
    "approval.denied": t`Denied`,
    "approval.used": t`Approval used`,
    "approval.revoked": t`Approval revoked`,
    "approval.expired": t`Request expired`,
    "approval.installation": t`Approved at installation`,
    "fact.confirmed": t`Fact confirmed`,
    "fact.active": t`Fact active`,
    "fact.rejected": t`Fact rejected`,
    "fact.revoked": t`Fact revoked`,
    "document.proposed": t`Document proposed`,
    "document.approved": t`Document approved`,
    "document.rejected": t`Document rejected`,
    "document.delivered": t`Document sent`,
    "email.delivered": t`Email with attachment sent`,
    "loop.started": t`Loop started`,
    "loop.goal": t`Loop: goal reached`,
    "loop.budget": t`Loop: budget spent`,
    "loop.flat": t`Loop: no improvement`,
    "loop.running": t`Loop resumed`,
    "exam.harvested": t`Exam question added`,
  };
  return (event: string) => labels[event] ?? event;
}

export function KoalaWorkEventsView({ events }: { events: KoalaWorkEventDto[] }) {
  const { t } = useLingui();
  const when = useWhen();
  const label = useEventLabel();
  if (!events.length)
    return (
      <Empty>
        <Trans>Nothing recorded yet.</Trans>
      </Empty>
    );
  const channels: Record<string, string> = {
    chat: t`from the chat`,
    app: t`from the app`,
    email: t`by email`,
    whatsapp: t`on WhatsApp`,
    telegram: t`on Telegram`,
    slack: t`on Slack`,
    sms: t`by SMS`,
    voice: t`by voice`,
  };
  const channel = (code: string) => channels[code] ?? code;
  const who = (event: KoalaWorkEventDto) =>
    event.actorName ??
    (event.actorKind === "agent"
      ? t`an agent`
      : event.actorKind === "system"
        ? t`Koala`
        : t`a person`);
  return (
    <ol className="flex flex-col divide-y rounded-xl border" aria-label={t`Event log`}>
      {events.map((event) => (
        <li
          key={event.id}
          className="flex flex-col gap-0.5 px-4 py-2.5 text-body-sm sm:flex-row sm:items-baseline sm:gap-3"
        >
          <time className="shrink-0 text-muted-foreground text-label sm:w-40" dateTime={event.at}>
            {when(event.at)}
          </time>
          <span className="font-medium">{label(event.event)}</span>
          <span className="min-w-0 flex-1 text-muted-foreground [overflow-wrap:anywhere]">
            {who(event)}
            {event.channel ? ` · ${channel(event.channel)}` : ""}
          </span>
          {event.detail ? (
            <span className="sm:ml-auto">
              <TechnicalDetail name={event.detail} />
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
