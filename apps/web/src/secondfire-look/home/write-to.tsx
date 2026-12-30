import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot, DashboardCardItem, HomeSources } from "@secondfire/contracts";
import { showReversingMarks } from "@secondfire/core";
import {
  cardTitle,
  firstJobDraft,
  firstJobIdeas,
  openingOffers,
} from "@secondfire/i18n/secondfire-home";
import { FieldLabel } from "@secondfire/ui-web";
import { useContext, useId, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { attachmentPickerAccept } from "../../lib/composer/attachment-picker-accept";
import { DraftReview } from "../../lib/composer/secondfire-draft-review";
import { useQueryUserId } from "../../lib/query/query";
import { isComposingKey } from "../../pages/shell/shell-shortcuts";
import { HomeFiles } from "../home-files";
import { Icon } from "../icons";
import { readWindowString, writeWindowString } from "../look-choice";
import { useChatDraft } from "./chat-draft";
import { useDraftDictation } from "./draft-dictation";
import { requestPreview } from "./request-words";

/** The box of the bot's own chat: what is written here waits there too. Only the chat sends. */
export function WriteTo({
  dictation,
  threadKey,
  bot,
  first,
  sources,
  opening,
}: {
  dictation: boolean;
  threadKey: string;
  bot: Bot;
  first: boolean;
  sources: HomeSources | null;
  /** What a new bot asks. The box answers it, and the jobs it proposes can fill the box. */
  opening: DashboardCardItem | undefined;
}) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const [text, save] = useChatDraft(threadKey);
  const preference = `secondfire.firstJob.${JSON.stringify([useQueryUserId(), bot.spaceId, threadKey])}`;
  const [suggest, setSuggest] = useState(
    () => !text && readWindowString(preference) !== "dismissed",
  );
  const talk = useDraftDictation(bot, threadKey, dictation);
  // Opening Home never writes into an empty chat. Typing, picking an idea or
  // continuing with this suggestion is the first action that accepts its text.
  const proposal =
    first && !opening && suggest && !text && !talk.recording && sources
      ? firstJobDraft(bot, sources)
      : "";
  const write = (value: string) => {
    setSuggest(false);
    // Once carried to chat, the example belongs to the draft. Clearing it there must stick too.
    if (first && (!value || proposal)) writeWindowString(preference, "dismissed");
    save(value);
  };
  const name = showReversingMarks(bot.name);
  const offers = opening
    ? openingOffers(opening).map(showReversingMarks)
    : first && sources
      ? firstJobIdeas(bot, sources)
      : [];
  const path = `/app/${bot.id}`;
  const openChat = () => {
    if (proposal) write(proposal);
    navigate(path);
  };
  const input = useRef<HTMLInputElement>(null);
  const slot = useContext(HomeFiles);
  const attach = t`Add a file`;
  const mic = talk.recording ? t`Add to draft` : t`Dictate`;
  const status = talk.recording
    ? talk.recording.status === "transcribing"
      ? t`Transcribing…`
      : talk.recording.transcript || t`Listening…`
    : talk.error;
  const form = (
    <form
      className="look-write"
      data-first={first || undefined}
      onSubmit={(event) => {
        event.preventDefault();
        if (!talk.recording) openChat();
      }}
    >
      {first ? (
        <FieldLabel htmlFor={id} className="look-write-title">
          {opening ? (
            requestPreview(opening, cardTitle(opening))
          ) : proposal ? (
            <Trans>Your first task is ready. Change it as you like</Trans>
          ) : (
            <Trans>The first job, in your own words</Trans>
          )}
        </FieldLabel>
      ) : null}
      <DraftReview threadKey={threadKey} />
      <textarea
        ref={box}
        id={id}
        rows={first ? 2 : 1}
        value={text || proposal}
        aria-label={first ? undefined : t`Write to ${name}`}
        placeholder={t`Write to ${name}`}
        onChange={(event) => write(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || isComposingKey(event.nativeEvent)) return;
          event.preventDefault();
          if (!talk.recording) openChat();
        }}
      />
      {slot ? (
        <>
          <input
            ref={input}
            hidden
            multiple
            type="file"
            accept={attachmentPickerAccept(navigator.userAgent)}
            aria-label={attach}
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              if (!files.length) return;
              slot.current = { path, threadKey, files };
              navigate(path);
            }}
          />
          <button
            className="look-write-icon look-attach"
            type="button"
            aria-label={attach}
            title={attach}
            disabled={!!talk.recording}
            onClick={() => input.current?.click()}
          >
            <Icon name={first ? "attachment" : "plus"} size={first ? 18 : 19} />
          </button>
        </>
      ) : null}
      {dictation ? (
        <button
          type="button"
          className="look-write-icon"
          title={mic}
          aria-label={mic}
          onClick={talk.recording ? talk.submit : talk.start}
          disabled={talk.disabled}
        >
          <Icon name={talk.recording ? "check" : "microphone"} size={18} />
        </button>
      ) : null}
      {talk.recording ? (
        <button
          key="cancel"
          type="button"
          className="look-write-icon look-write-last"
          onClick={talk.cancel}
          aria-label={t`Cancel dictation`}
          title={t`Cancel dictation`}
        >
          <Icon name="close" size={18} />
        </button>
      ) : first ? (
        <button
          type="submit"
          className="look-button look-write-last"
          data-tone="decide"
          title={t`Continue in the chat`}
        >
          {text.trim() || proposal ? (
            /^a/i.test(name) ? (
              <Trans context="carry a draft to a bot whose name starts with A">
                Send to {name}
              </Trans>
            ) : (
              <Trans context="carry a draft to the bot chat">Send to {name}</Trans>
            )
          ) : (
            <Trans>Continue in the chat</Trans>
          )}
        </button>
      ) : (
        <button
          type="submit"
          className="look-write-icon look-write-last"
          title={t`Continue in the chat`}
        >
          <Icon name="send" size={18} />
          <span className="sr-only">
            <Trans>Continue in the chat</Trans>
          </span>
        </button>
      )}
      {status ? (
        <span className="look-write-status" role="status">
          {status}
        </span>
      ) : null}
    </form>
  );
  if (offers.length === 0) return form;
  const take = (offer: string) => {
    // What the person has already written stays.
    write(text.trim() && !offers.includes(text) ? `${text}\n${offer}` : offer);
    box.current?.focus();
  };
  return (
    <>
      {form}
      <ul className="look-offers" aria-label={t`Ideas to start from`}>
        {offers.map((offer) => (
          <li key={offer}>
            <button type="button" onClick={() => take(offer)}>
              {offer}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
