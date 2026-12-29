import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot, DashboardCardItem } from "@secondfire/contracts";
import { cardTitle, openingOffers } from "@secondfire/i18n/secondfire-home";
import { needsLocalVoice } from "@secondfire/secondfire-brand/voice";
import { FieldLabel } from "@secondfire/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useContext, useId, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useCallSession } from "../../lib/calls/call-session";
import { attachmentPickerAccept } from "../../lib/composer/attachment-picker-accept";
import { appendComposerDraftText } from "../../lib/composer/composer-draft";
import { DraftReview } from "../../lib/composer/secondfire-draft-review";
import { createSpaceRpc } from "../../lib/query/rpc";
import { useHoldToTalk } from "../../pages/shell/composer/hold-to-talk";
import { isComposingKey } from "../../pages/shell/shell-shortcuts";
import { HomeFiles } from "../home-files";
import { Icon } from "../icons";
import { useLookQueries } from "../look-reads";
import { useChatDraft } from "./chat-draft";

/** The box of the bot's own chat: what is written here waits there too. Only the chat sends. */
export function WriteTo({
  dictation,
  threadKey,
  bot,
  first,
  opening,
}: {
  dictation: boolean;
  threadKey: string;
  bot: Bot;
  first: boolean;
  /** What a new bot asks. The box answers it, and the jobs it proposes can fill the box. */
  opening: DashboardCardItem | undefined;
}) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const [text, write] = useChatDraft(threadKey);
  const { name } = bot;
  const offers = opening ? openingOffers(opening) : [];
  const path = `/app/${bot.id}`;
  const openChat = () => navigate(path);
  const input = useRef<HTMLInputElement>(null);
  const slot = useContext(HomeFiles);
  const onCall = useCallSession() !== null;
  const queries = useLookQueries();
  const { data: voice } = useQuery({ ...queries.voice.status.queryOptions(), enabled: false });
  const talk = useHoldToTalk({
    draftKey: threadKey,
    hasDraft: true,
    disabled: !dictation || onCall,
    threadId: bot.threadId,
    transcribe: voice ? Boolean(voice.transcribe) : undefined,
    localOnly: () =>
      needsLocalVoice(
        () => createSpaceRpc(bot.spaceId).threads.get({ botId: bot.id }),
        bot.threadId,
      ),
    onText: (words) => appendComposerDraftText(threadKey, words),
  });
  const attach = t`Add a file`;
  const mic = talk.recording ? t`Add to draft` : t`Dictate`;
  const status = talk.recording
    ? talk.transcribing
      ? t`Transcribing…`
      : talk.transcript || t`Listening…`
    : talk.notice;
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
          {opening ? cardTitle(opening) : <Trans>The first job, in your own words</Trans>}
        </FieldLabel>
      ) : null}
      <DraftReview threadKey={threadKey} />
      <textarea
        ref={box}
        id={id}
        rows={first ? 2 : 1}
        value={text}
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
              openChat();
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
          onClick={talk.recording ? talk.submit : talk.startHandsFree}
          disabled={onCall || talk.transcribing}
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
        <button type="submit" className="look-button look-write-last" data-tone="decide">
          <Trans>Continue in the chat</Trans>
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
