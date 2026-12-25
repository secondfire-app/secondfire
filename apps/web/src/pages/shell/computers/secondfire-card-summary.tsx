import type { cardSummary, PilotSendSummary } from "@rakazo/i18n/secondfire-freefall-actions";
import { SecondfireLoginSummary } from "./secondfire-login-summary";

const WORDS = "whitespace-pre-wrap wrap-anywhere";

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
      {send.rows.length ? (
        <dl className="mt-3 grid grid-cols-[fit-content(40%)_minmax(0,1fr)] gap-x-4 gap-y-1.5">
          {send.rows.map(({ label, value }, index) => (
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
      ) : null}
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
      {send.adds ? (
        <section className="mt-3 border-t border-border pt-3 text-body-sm">
          <div className="font-medium">{send.adds.title}</div>
          <div dir="auto" className={`mt-1 ${WORDS}`}>
            {send.adds.text}
          </div>
        </section>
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
