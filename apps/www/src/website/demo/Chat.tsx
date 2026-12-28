import { Button } from "@secondfire/ui-web/components/ui/button";
import { ChatCard } from "@secondfire/web/src/components/messages/ChatCard";
import { OptionRow } from "@secondfire/web/src/components/messages/OptionRow";
import { Fragment, useEffect, useRef } from "react";
import type { Language } from "../copy";
import { people } from "../copy";
import { Avatar, Icon } from "./Identity";
import type { DemoState } from "./playback";
import { Step } from "./playback";

function Handoff({ demo }: { demo: DemoState }) {
  const { scene, play, copy } = demo;
  const { step } = play;
  const returned = step >= Step.Reply;
  const expanded = step <= Step.Reply;
  return (
    <details
      className="exchange"
      open={expanded}
      onToggle={(event) => {
        const detail = event.currentTarget;
        if (detail.open === expanded) return;
        demo.pause();
        // Keep the handoff and decision together without scrolling the surrounding page.
        const decision = detail.nextElementSibling;
        const log = detail.parentElement;
        if (detail.open && decision && log) {
          const frame = log.getBoundingClientRect();
          const available = detail.getBoundingClientRect().top - frame.top;
          const missing = decision.getBoundingClientRect().bottom - frame.bottom;
          log.scrollTop += Math.max(0, Math.min(available, missing + 10));
        }
      }}
    >
      <summary>
        <Icon name="handoff" />
        {returned ? copy.received : copy.sent} <Avatar id={scene.peer} size={18} />
        {people[scene.peer].name}
        <Icon name="down" />
      </summary>
      <div>
        <p>
          <Avatar id={scene.lead} size={22} />{" "}
          <span>
            <b>{people[scene.lead].name}</b> {scene.ask}
          </span>
        </p>
        <p>
          <Avatar id={scene.peer} />
          <span>
            <b>{people[scene.peer].name}</b> {returned ? scene.reply : `${copy.pending}…`}
          </span>
        </p>
      </div>
    </details>
  );
}

export function Chat({ demo, language }: { demo: DemoState; language: Language }) {
  const { scene, play, copy, status, panel } = demo;
  const { step, draft, choice, feedback, history } = play;
  function replies(position: "beforeResult" | "afterResult") {
    return history.map(({ question, reply, at }, index) =>
      at !== position ? null : (
        <Fragment key={`${index}-${question}`}>
          <p className="bubble">
            <span className="sr-only">{copy.owner} </span>
            {question}
          </p>
          <p className="feedback">{reply}</p>
        </Fragment>
      ),
    );
  }
  const lead = people[scene.lead];
  const transcript = useRef<HTMLDivElement>(null);
  const decide = step === Step.Decide;
  const started = step > Step.Draft;
  const answered = step >= Step.Answer;
  const placeholder = decide
    ? copy.choose
    : step === Step.Done
      ? copy.again
      : `${copy.message} ${lead.name}…`;
  useEffect(() => {
    const element = transcript.current!;
    const overflow = element.scrollHeight - element.clientHeight;
    element.scrollTop = overflow > 20 ? overflow : 0;
  }, [step, history, feedback, panel]);
  return (
    <section className="chat-pane" aria-label={copy.chat}>
      <div className="chat-header">
        <Avatar id={scene.lead} size={26} />
        <div>
          <h3>{lead.name}</h3>
          <span>{lead.role[language]}</span>
        </div>
        <p className="work" role="status">
          {status}
        </p>
      </div>
      <div
        className="transcript"
        ref={transcript}
        role="log"
        aria-label={copy.chat}
        aria-live={play.manual || play.paused ? "polite" : "off"}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: The scrollable conversation needs focus for keyboard history navigation.
        tabIndex={0}
      >
        {!started && <p>{copy.greeting}</p>}
        {started && (
          <p className="bubble">
            <span className="sr-only">{copy.owner} </span>
            {play.request}
          </p>
        )}
        {step >= Step.Start && <p>{scene.start}</p>}
        {step >= Step.Ask && <Handoff demo={demo} />}
        {step >= Step.Decide && (
          <ChatCard
            className="decision"
            role="group"
            aria-label={scene.question}
            onFocus={demo.pause}
          >
            <p>{scene.question}</p>
            {answered && !play.manual && <small>{copy.ownerChoice}</small>}
            {scene.choices.map((text, i) =>
              answered && choice !== i ? null : (
                <OptionRow
                  key={text}
                  letter={i ? "B" : "A"}
                  selected={answered ? choice === i : undefined}
                  disabled={answered}
                  onClick={() => {
                    demo.choose(i === 0 ? 0 : 1);
                    if (document.activeElement?.matches(":focus-visible"))
                      transcript.current?.focus({ preventScroll: true });
                  }}
                >
                  {text}
                </OptionRow>
              ),
            )}
          </ChatCard>
        )}
        {replies("beforeResult")}
        {step === Step.Done && (
          <p className="outcome">
            <Icon name="done" />
            {scene.kind === "customer" ? (
              <span>
                {copy.ready} <q>{scene.results[choice]}</q>
              </span>
            ) : (
              scene.results[choice]
            )}
          </p>
        )}
        {replies("afterResult")}
        {feedback && (
          <p role="status" className="feedback">
            {feedback}
          </p>
        )}
      </div>
      <form
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          demo.send();
        }}
      >
        <textarea
          ref={demo.composer}
          rows={started ? 1 : 2}
          maxLength={240}
          autoComplete="off"
          placeholder={placeholder}
          aria-label={`${copy.message} ${lead.name}`}
          value={draft}
          onFocus={demo.pause}
          onChange={(event) => demo.edit(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              demo.send();
            }
          }}
        />
        <Button type="submit" size="icon-lg" disabled={!draft.trim()} aria-label={copy.send}>
          <Icon name="send" />
        </Button>
      </form>
    </section>
  );
}
