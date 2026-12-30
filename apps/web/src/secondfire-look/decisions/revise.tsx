import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot, DashboardCardItem, HomeMail } from "@secondfire/contracts";
import { deadlineSignal, showReversingMarks, withAbort } from "@secondfire/core";
import type { SendCommand } from "@secondfire/core/secondfire-home";
import { mailboxLabel } from "@secondfire/core/secondfire-home";
import { cardTitle } from "@secondfire/i18n/secondfire-home";
import { Field, FieldLabel } from "@secondfire/ui-web";
import { MarkedField } from "../../components/messages/secondfire-marks-notice";
import { canDisplay, MailDocument, useReviewedMail } from "../home/mail-files";
import { BotFace } from "../home/parts";
import { RequestFace } from "../home/request-face";
import { Icon } from "../icons";
import { usePastDue, WhenDue } from "./later";
import "./revise.css";
import type { ReactNode } from "react";
import { createContext, useCallback, useId, useRef, useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { useQueryUserId } from "../../lib/query/query";
import { useEventListener } from "../../lib/use-event-listener";
import { HomeDialog } from "../home/home-dialog";
import { useLookQueries, useWindowSpaceId } from "../look-reads";
import { useOnline } from "../online";
import { useEditGuard } from "./edit-navigation";
import { refreshDecision } from "./undo";

type Draft = {
  bot: Bot | undefined;
  card: DashboardCardItem;
  mail: HomeMail;
  command: SendCommand;
  deadline?: string;
};

export const Editing = createContext<((draft: Draft) => void) | null>(null);

/** Keep the original version and the typed text above the changing cards, in this Space only. */
export function MailEditor({
  now,
  cards,
  children,
}: {
  now: Date;
  cards: DashboardCardItem[] | undefined;
  children: ReactNode;
}) {
  const [draft, edit] = useState<Draft | null>(null);
  return (
    <Editing value={draft ? null : edit}>
      {children}
      {draft ? (
        <Revise
          {...draft}
          now={now}
          removed={!!cards && !cards.some((item) => item.id === draft.card.id)}
          close={() => edit(null)}
        />
      ) : null}
    </Editing>
  );
}

/** Only an explicit save or close can dismiss this editor. A refresh can only restrict saving. */
function Revise({
  bot,
  card,
  now,
  mail,
  command,
  deadline,
  removed,
  close,
}: Draft & { now: Date; removed: boolean; close: () => void }) {
  const { t } = useLingui();
  const addressId = useId();
  const subjectId = useId();
  const bodyId = useId();
  const userId = useQueryUserId();
  const spaceId = useWindowSpaceId();
  const queries = useLookQueries();
  const file = mail.attachments[0];
  const filename = showReversingMarks(file?.name ?? "");
  const fixed = file !== undefined;
  const original = mailboxLabel(mail.to).address;
  const [address, change] = useState(original);
  const [subject, retitle] = useState(mail.subject);
  const [body, rewrite] = useState(mail.body);
  const [state, setState] = useState<"ready" | "saving" | "stale" | "failed">("ready");
  const saving = useRef(false);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const [discard, ask] = useState<{ leave?: () => void } | null>(null);
  const confirmDiscard = useCallback((leave?: () => void) => {
    if (!saving.current) ask((first) => first ?? { leave });
  }, []);
  const online = useOnline();
  const current = useReviewedMail(card, 0, "edit");
  const expired = usePastDue(now, deadline);
  const stale =
    state === "stale" ||
    removed ||
    expired ||
    (current.confirmed &&
      (current.mail?.review?.version !== command.version ||
        !current.mail.review.editable ||
        !!current.mail.review.held));
  // A later network error cannot turn a rejected revision back into an editable one.
  if (stale && state !== "stale" && state !== "saving") setState("stale");
  const changed = subject !== mail.subject || body !== mail.body || address !== original;
  const valid =
    !!address.trim() &&
    !!body.trim() &&
    !!subject.trim() &&
    ![address, body, subject].some((value) => /\p{Bidi_Control}/u.test(value));
  const busy = state === "saving";
  const canSave = !stale && online && changed && valid && !busy && !discard;
  useEditGuard(changed, confirmDiscard);
  useEventListener(changed ? window : null, "beforeunload", (event) => {
    event.preventDefault();
    event.returnValue = true;
  });
  const requestClose = () => {
    if (saving.current) return;
    if (changed) confirmDiscard();
    else close();
  };
  async function save() {
    if (!userId || !spaceId || saving.current || !canSave) return;
    if (deadline && Date.parse(deadline) <= Date.now()) return setState("stale");
    saving.current = true;
    setState("saving");
    try {
      const signal = deadlineSignal(30_000);
      const saved = await withAbort(
        queries.dashboard.reviseHomeMail.call(
          { ...command, subject, body, ...(fixed || address === original ? {} : { address }) },
          { signal },
        ),
        signal,
      );
      if (saved) close();
      else setState("stale");
    } catch {
      setState("failed");
    } finally {
      saving.current = false;
      refreshDecision(userId, spaceId);
    }
  }
  return (
    <HomeDialog
      className="look-revise"
      title={t`Edit the email`}
      onClose={requestClose}
      initialFocus={fieldRef}
    >
      <div className="look-revise-layout">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <header>
            <RequestFace
              card={card}
              subject={{ kind: "email", title: mail.subject, text: mail.body, detail: mail.to }}
            >
              <BotFace bot={bot} size={28} activity="waiting" />
            </RequestFace>
            <div>
              <b>{cardTitle(card)}</b>
              <p>{showReversingMarks(card.botName)}</p>
            </div>
            {deadline ? <WhenDue now={now} deadline={deadline} /> : null}
          </header>
          <div className="look-revise-fields">
            <Field>
              <FieldLabel htmlFor={addressId}>
                <Trans context="Gmail send confirmation">To</Trans>
              </FieldLabel>
              <MarkedField value={address} original={original} onChange={change} disabled={busy}>
                {(field) => (
                  <input
                    id={addressId}
                    type={fixed ? "text" : "email"}
                    required
                    maxLength={254}
                    disabled={busy}
                    {...field}
                    readOnly={fixed || field.readOnly}
                  />
                )}
              </MarkedField>
            </Field>
            <Field>
              <FieldLabel htmlFor={subjectId}>
                <Trans>Subject</Trans>
              </FieldLabel>
              <MarkedField
                value={subject}
                original={mail.subject}
                onChange={retitle}
                disabled={busy}
              >
                {(field) => (
                  <input
                    id={subjectId}
                    type="text"
                    required
                    maxLength={500}
                    disabled={busy}
                    {...field}
                  />
                )}
              </MarkedField>
            </Field>
            <Field>
              <FieldLabel className="sr-only" htmlFor={bodyId}>
                <Trans context="email draft">Message</Trans>
              </FieldLabel>
              <MarkedField value={body} original={mail.body} onChange={rewrite} disabled={busy}>
                {(field) => (
                  <textarea
                    ref={fieldRef}
                    id={bodyId}
                    required
                    maxLength={20000}
                    disabled={busy}
                    {...field}
                  />
                )}
              </MarkedField>
            </Field>
            {file ? (
              <div className="look-pinned-file">
                <span>
                  <Icon name="attachment" size={16} />
                  <bdi>{filename}</bdi>
                </span>
                <p>
                  <Trans>To change the recipient of an attachment, ask for a new draft.</Trans>
                </p>
              </div>
            ) : null}
          </div>
          {stale ? (
            <p role="alert">
              <Trans>
                This request may have changed. Copy your edits before closing and check the draft.
              </Trans>
            </p>
          ) : !online ? (
            <p role="status">
              <Trans>Reconnect to save this draft.</Trans>
            </p>
          ) : state === "failed" ? (
            <p role="alert">
              <Trans>Could not confirm the changes. Check the draft again.</Trans>
            </p>
          ) : null}
          <div className="look-actions">
            <button
              className="look-button"
              type="button"
              data-tone="quiet"
              onClick={requestClose}
              disabled={busy}
            >
              <Trans>Cancel</Trans>
            </button>
            <button className="look-button" type="submit" data-tone="decide" disabled={!canSave}>
              <Trans>Save draft</Trans>
            </button>
          </div>
        </form>
        {file?.preview && canDisplay(file) ? (
          <section aria-label={filename} className="look-revise-proof">
            <b>{filename}</b>
            <MailDocument source={file.preview} name={filename} />
          </section>
        ) : null}
      </div>
      {discard ? (
        <ConfirmDialog
          title={t`Discard your edits?`}
          description={t`Closing will discard the text in this window.`}
          confirmLabel={t`Discard changes`}
          onCancel={() => ask(null)}
          onConfirm={() => {
            close();
            discard.leave?.();
          }}
        />
      ) : null}
    </HomeDialog>
  );
}
