import { ph } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot, DashboardCardItem, HomeMail } from "@secondfire/contracts";
import { showReversingMarks } from "@secondfire/core";
import { firstName, homeSendTarget, mailboxLabel } from "@secondfire/core/secondfire-home";
import { use, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../icons";
import { cardPath } from "../look-address";
import { useOnline } from "../online";
import { Later, usePastDue } from "./later";
import { Editing } from "./revise";
import { useDecision } from "./undo";

/** The smaller cards never decide a partial proposal. A change of size can remove the shortcut. */
function entire(article: HTMLElement, attachment: boolean) {
  const detail = article.querySelector<HTMLElement>(".look-letter");
  if (!detail?.clientHeight || detail.scrollHeight > detail.clientHeight) return false;
  const preview = article.querySelector<HTMLElement>(".look-preview");
  if (attachment && (!preview?.clientWidth || !preview.clientHeight)) return false;
  for (const field of article.querySelectorAll<HTMLElement>(
    "dd, .look-letter, .look-attachments b",
  )) {
    if (field.scrollWidth > field.clientWidth || field.scrollHeight > field.clientHeight)
      return false;
  }
  return true;
}

type Args = {
  bot: Bot | undefined;
  card: DashboardCardItem;
  mail: HomeMail | null;
  marked: boolean;
  now: Date;
  detail?: boolean;
  preview?: boolean;
  deadline?: string;
  later: (at: number) => void;
};

export function Actions({
  bot,
  card,
  mail,
  marked,
  now,
  detail = false,
  preview = false,
  deadline,
  later,
}: Args) {
  const { t } = useLingui();
  const online = useOnline();
  const box = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState(false);
  const edit = use(Editing);
  const target = homeSendTarget(card);
  const version = mail?.review?.version;
  const command = target && version ? { ...target, version } : null;
  const file = !!mail?.attachments.length;
  const { name, address } = mailboxLabel(showReversingMarks(mail?.to ?? ""));
  const person = firstName(name) || address;
  const { entry, reserve } = useDecision(command, address, mail?.review?.held);
  const expires = deadline ? Date.parse(deadline) : Infinity;
  const tooLate = usePastDue(now, deadline, 5000);
  const expired = usePastDue(now, deadline);
  const available = !!(
    edit &&
    !marked &&
    detail &&
    reserve &&
    online &&
    !tooLate &&
    (!file || preview)
  );
  useLayoutEffect(() => {
    const article = box.current?.closest("article");
    if (!article || !available) {
      setFits(false);
      return;
    }
    const check = () => setFits(entire(article, file));
    check();
    const watch = new ResizeObserver(check);
    watch.observe(article);
    for (const node of article.querySelectorAll(".look-letter, .look-preview, .look-attachments"))
      watch.observe(node);
    return () => watch.disconnect();
  }, [file, available]);

  if (mail?.review?.held)
    return (
      <div className="look-actions" role="status">
        <Trans>Preparing to send…</Trans>
      </div>
    );
  const direct = available && fits;
  const send = /^a/i.test(person)
    ? t({ message: `Send to ${person}`, context: "recipient beginning with A" })
    : t`Send to ${ph({ person })}`;
  return (
    <div ref={box} className="look-actions">
      {online ? null : (
        <span className="look-off">
          <Icon name="offline" />
          <Trans>Without a network you can read, not decide</Trans>
        </span>
      )}
      {direct && reserve ? (
        <button
          type="button"
          className="look-button look-send"
          data-tone="decide"
          onKeyDown={(event) => {
            if (event.repeat) event.preventDefault();
          }}
          onClick={(event) => {
            const article = event.currentTarget.closest("article");
            if (
              !navigator.onLine ||
              !article ||
              !entire(article, file) ||
              expires <= Date.now() + 5000
            ) {
              setFits(false);
              return;
            }
            reserve(event);
          }}
        >
          {send}
        </button>
      ) : null}
      {direct ? null : (
        <Link className="look-button" data-tone="open" to={cardPath(card.id)}>
          {online ? <Trans>Read and decide</Trans> : <Trans>Open</Trans>}
        </Link>
      )}
      {online &&
      !entry &&
      !marked &&
      detail &&
      command &&
      edit &&
      mail?.review?.editable &&
      !expired ? (
        <button
          className="look-button"
          type="button"
          data-tone="open"
          onClick={() => {
            if (expires > Date.now()) edit({ bot, card, mail, command, deadline });
          }}
        >
          <Trans context="edit an email on Home">Edit</Trans>
        </button>
      ) : null}
      {online ? <Later now={now} deadline={deadline} change={later} /> : null}
    </div>
  );
}
