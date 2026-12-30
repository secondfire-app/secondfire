import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot, DashboardCardItem, HomeMail } from "@secondfire/contracts";
import { deadlineSignal, showReversingMarks, withAbort } from "@secondfire/core";
import type { SendCommand } from "@secondfire/core/secondfire-home";
import { mailboxLabel } from "@secondfire/core/secondfire-home";
import { cardTitle } from "@secondfire/i18n/secondfire-home";
import { Field, FieldLabel } from "@secondfire/ui-web";
import { MarkedField } from "../../components/messages/secondfire-marks-notice";
import { canDisplay, MailDocument } from "../home/mail-files";
import { BotFace } from "../home/parts";
import { RequestFace } from "../home/request-face";
import { Icon } from "../icons";
import { WhenDue } from "./later";
import "./revise.css";
import { useId, useRef, useState } from "react";
import { useQueryUserId } from "../../lib/query/query";
import { HomeDialog } from "../home/home-dialog";
import { useLookQueries, useWindowSpaceId } from "../look-reads";
import { refreshDecision } from "./undo";

/** The new message must be shown from the server before another click can authorize it. */
export function Revise({
  bot,
  card,
  now,
  mail,
  command,
  close,
}: {
  bot: Bot | undefined;
  card: DashboardCardItem;
  now: Date;
  mail: HomeMail;
  command: SendCommand;
  close: () => void;
}) {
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
  const changed = subject !== mail.subject || body !== mail.body || address !== original;
  const valid =
    !!address.trim() &&
    !!body.trim() &&
    !!subject.trim() &&
    ![address, body, subject].some((value) => /\p{Bidi_Control}/u.test(value));
  async function save() {
    if (!userId || !spaceId || saving.current || !changed || !valid) return;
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
  const busy = state === "saving";
  return (
    <HomeDialog className="look-revise" title={t`Edit the email`} onClose={close}>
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
            {mail.deadline ? <WhenDue now={now} deadline={mail.deadline} /> : null}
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
                  <textarea id={bodyId} required maxLength={20000} disabled={busy} {...field} />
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
          {state === "stale" ? (
            <p role="alert">
              <Trans>This request may have changed. Open it again.</Trans>
            </p>
          ) : state === "failed" ? (
            <p role="alert">
              <Trans>Could not confirm the changes. Check the draft again.</Trans>
            </p>
          ) : null}
          <div className="look-actions">
            <button className="look-button" type="button" data-tone="quiet" onClick={close}>
              <Trans>Cancel</Trans>
            </button>
            <button
              className="look-button"
              type="submit"
              data-tone="decide"
              disabled={!valid || !changed || busy || state === "stale"}
            >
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
    </HomeDialog>
  );
}
