import type { cardSummary, PilotSendSummary } from "@secondfire/i18n/secondfire-freefall-actions";
import { Collapsible, CollapsibleContent, CollapsibleTrigger, cn } from "@secondfire/ui-web";
import { ChevronDown } from "lucide-react";
import { SecondfireLoginSummary } from "./secondfire-login-summary";

const WORDS = "whitespace-pre-wrap wrap-anywhere";

function Rows({ rows, className }: { rows: PilotSendSummary["rows"]; className: string }) {
  if (!rows.length) return null;
  return (
    <dl
      className={cn("grid grid-cols-[fit-content(40%)_minmax(0,1fr)] gap-x-4 gap-y-1.5", className)}
    >
      {rows.map(({ label, value }, index) => (
        <div key={index} className="contents">
          <dt className="text-muted-foreground wrap-anywhere">
            <bdi>{label}</bdi>
          </dt>
          <dd className={`font-medium ${WORDS}`}>
            <bdi>{value || "—"}</bdi>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** What Pilot is about to send: to whom and what in rows, then the whole text, never cut. */
function SendSummary({ send }: { send: PilotSendSummary }) {
  const named = send.texts.length > 1;
  return (
    <div data-testid="pilot-send" className="flex min-w-0 flex-col text-body-lg text-foreground">
      <div className="text-label font-medium text-warning">{send.waiting}</div>
      <div className="mt-1 font-semibold">{send.title}</div>
      <div className="mt-0.5 flex flex-wrap gap-x-3 text-body-sm text-muted-foreground wrap-anywhere">
        {send.place.map((part, index) => (
          <bdi key={index}>{part}</bdi>
        ))}
      </div>
      {send.doubt ? <p className="mt-2 font-medium text-warning">{send.doubt}</p> : null}
      {send.notes.map((note, index) => (
        <p key={index} className="mt-2 text-body-sm wrap-anywhere">
          {note}
        </p>
      ))}
      <Rows rows={send.rows} className="mt-3" />
      {send.texts.map(({ label, value }, index) => (
        <section
          key={index}
          aria-label={label}
          className="mt-3 border-t border-border pt-3 leading-relaxed"
        >
          {named ? (
            <div className="mb-1 text-body-sm text-muted-foreground wrap-anywhere">{label}</div>
          ) : null}
          <div dir="auto" className={WORDS}>
            {value}
          </div>
        </section>
      ))}
      {send.address ? (
        <section className="mt-3 border-t border-border pt-3 text-body-sm">
          <div className="text-muted-foreground">{send.address.title}</div>
          <div className={WORDS}>
            <bdi>{send.address.value}</bdi>
          </div>
        </section>
      ) : null}
      {send.adds ? (
        <section className="mt-3 border-t border-border pt-3">
          <div className="font-medium">{send.adds.title}</div>
          <Rows rows={send.adds.rows} className="mt-1.5" />
        </section>
      ) : null}
      {send.quiet ? (
        <Collapsible className="mt-3 border-t border-border pt-1 text-body-sm">
          <CollapsibleTrigger className="group flex min-h-9 w-full cursor-pointer items-center justify-between gap-3 rounded-lg text-start text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {`${send.quiet.title} ${send.quiet.rows.length}`}
            <ChevronDown
              aria-hidden
              size={15}
              className="shrink-0 transition-transform duration-150 group-data-panel-open:rotate-180 motion-reduce:transition-none"
            />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <Rows rows={send.quiet.rows} className="pb-1" />
          </CollapsibleContent>
        </Collapsible>
      ) : null}
    </div>
  );
}

export function SecondfireCardSummary({
  summary,
}: {
  summary: NonNullable<ReturnType<typeof cardSummary>>;
}) {
  return "send" in summary ? (
    <SendSummary send={summary} />
  ) : (
    <SecondfireLoginSummary login={summary} />
  );
}
