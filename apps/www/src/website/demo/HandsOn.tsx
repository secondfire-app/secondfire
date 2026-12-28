import { Button } from "@secondfire/ui-web/components/ui/button";
import { ChatCard } from "@secondfire/web/src/components/messages/ChatCard";
import { OptionRow } from "@secondfire/web/src/components/messages/OptionRow";
import { useRef, useState } from "react";
import type { Language } from "../copy";
import { page, people } from "../copy";
import { Avatar, Icon } from "./Identity";
import type { DemoState } from "./playback";
import { Step } from "./playback";
import { Note } from "./Workspace";
import "./hands-on.css";

function ToolSettings({ language }: { language: Language }) {
  const copy = page[language];
  const options = [copy.search, copy.fetch];
  const picker = useRef<HTMLSelectElement>(null);
  const [disabled, setDisabled] = useState<string[]>([copy.search]);
  return (
    <div className="tool-settings">
      <label>
        <span>
          <Avatar id={0} size={22} />
          Ada · {copy.disabledTool}
        </span>
        <select
          ref={picker}
          aria-label={copy.disable}
          value=""
          disabled={disabled.length === options.length}
          onChange={(event) => {
            if (event.currentTarget.value) setDisabled([...disabled, event.currentTarget.value]);
          }}
        >
          <option value="">{copy.disable}</option>
          {options
            .filter((tool) => !disabled.includes(tool))
            .map((tool) => (
              <option key={tool}>{tool}</option>
            ))}
        </select>
      </label>
      {disabled.map((tool) => (
        <div key={tool}>
          {tool}
          <Button
            size="icon"
            variant="ghost"
            aria-label={`${copy.enable} · ${tool}`}
            title={`${copy.enable} · ${tool}`}
            onClick={() => {
              setDisabled(disabled.filter((item) => item !== tool));
              requestAnimationFrame(() => picker.current?.focus({ preventScroll: true }));
            }}
          >
            <Icon name="close" />
          </Button>
        </div>
      ))}
    </div>
  );
}

function Phone({ demo }: { demo: DemoState }) {
  const { language, copy, customerIndex } = demo;
  const scene = demo.list[customerIndex]!;
  const job = demo.queue[customerIndex];
  const chosen = job?.step === Step.Done ? job.choice : undefined;
  const result = useRef<HTMLParagraphElement>(null);
  const first = useRef<HTMLDivElement>(null);
  return (
    <div className="pocket">
      <fieldset className="handset" aria-label={page[language].phone}>
        <div className="receiver" aria-hidden="true" />
        <div className="phone-header">
          <Avatar id={scene.lead} size={26} />
          <div>
            <strong>{people[scene.lead].name}</strong>
            <span>{people[scene.lead].role[language]}</span>
          </div>
        </div>
        <div className="phone-chat" ref={first}>
          {chosen === undefined && <p className="phone-pending">{copy.you}</p>}
          <p className="bubble">{scene.request}</p>
          {chosen === undefined && (
            <p className="phone-reply">
              <Avatar id={scene.peer} size={22} />
              <span>
                <strong>{people[scene.peer].name}</strong> {scene.reply}
              </span>
            </p>
          )}
          <ChatCard role="group" aria-label={scene.question} className="phone-choice">
            <p>{scene.question}</p>
            {scene.choices.map((text, i) =>
              chosen !== undefined && chosen !== i ? null : (
                <OptionRow
                  key={text}
                  letter={i ? "B" : "A"}
                  selected={chosen === undefined ? undefined : chosen === i}
                  disabled={chosen !== undefined}
                  onClick={() => {
                    demo.phoneChoice(i === 0 ? 0 : 1);
                    requestAnimationFrame(() => result.current?.focus({ preventScroll: true }));
                  }}
                >
                  {text}
                </OptionRow>
              ),
            )}
          </ChatCard>
          {chosen !== undefined && (
            <>
              <p ref={result} className="phone-answer" tabIndex={-1}>
                <strong>{copy.ready}</strong> {scene.results[chosen]}
              </p>
              <Button
                variant="ghost"
                size="lg"
                onClick={() => {
                  demo.phoneChoice();
                  requestAnimationFrame(() =>
                    first.current?.querySelector("button")?.focus({ preventScroll: true }),
                  );
                }}
              >
                <Icon name="replay" />
                {copy.restart}
              </Button>
            </>
          )}
        </div>
      </fieldset>
    </div>
  );
}

export function HandsOn({ demo }: { demo: DemoState }) {
  const { language, scene, peerActive } = demo;
  const agent = peerActive ? scene.peer : scene.lead;
  const copy = page[language];
  const icons = ["tune", "computer", "memory", "lock"] as const;
  return (
    <section id="control" className="roles wrap split" aria-labelledby="control-title">
      <div className="explanation">
        <p className="eyebrow">{copy.privacy}</p>
        <h2 id="control-title">{copy.control}</h2>
        <p>{copy.devices}</p>
        <div className="permissions">
          {copy.roles.map(([title, detail], i) => (
            <details key={title} name="permissions">
              <summary>
                <Icon name={icons[i]!} />
                {title}
                <Icon name="down" />
              </summary>
              <p>{detail}</p>
              {i === 0 ? (
                <ToolSettings language={language} />
              ) : i === 1 ? (
                <div className="screen-link">
                  <Avatar id={agent} />
                  <strong>{people[agent].name}</strong>
                  <span>{scene.window}</span>
                  <Button variant="outline" aria-haspopup="dialog" onClick={demo.openComputer}>
                    {copy.open}
                    <Icon name="expand" />
                  </Button>
                </div>
              ) : i === 2 ? (
                <Note demo={demo} id={2} task={demo.customerIndex} active />
              ) : null}
            </details>
          ))}
        </div>
      </div>
      <Phone demo={demo} />
    </section>
  );
}
