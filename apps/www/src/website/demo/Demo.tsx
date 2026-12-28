import { Button } from "@secondfire/ui-web/components/ui/button";
import { useEffect, useState } from "react";
import type { Language } from "../copy";
import { page, people } from "../copy";
import { Chat } from "./Chat";
import { HandsOn } from "./HandsOn";
import { Icon } from "./Identity";
import type { DemoState } from "./playback";
import { Step, useDemo } from "./playback";
import { Workspace } from "./Workspace";
import "./demo.css";

export function Demo({ language }: { language: Language }) {
  const demo = useDemo(language);
  const copy = page[language];
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return (
    <>
      <section className="showcase wrap" id="demo" aria-label={demo.copy.workspace}>
        <fieldset className="theatre" disabled={!ready} aria-busy={!ready}>
          <legend className="sr-only">{demo.copy.workspace}</legend>
          {["watch", "try", ...demo.list.map((job) => job.kind)].map((id) => (
            <span className="anchor" id={id} key={id} />
          ))}
          <Simulation demo={demo} />
        </fieldset>
        <p className="disclosure">
          <span>
            {copy.company} · {copy.industry}.{" "}
          </span>
          {copy.disclosure}
        </p>
      </section>
      <HandsOn demo={demo} />
    </>
  );
}

function Queue({ demo }: { demo: DemoState }) {
  const { queue, list, play, copy } = demo;
  const count = list.filter((_, i) => queue[i]?.step === Step.Done).length;
  return (
    <div className="queue">
      <fieldset className="tasks">
        <legend>{copy.tasks}</legend>
        {list.map((scene, i) => {
          const job = queue[i];
          const next = job?.step;
          const state =
            next === undefined || next === Step.Draft
              ? "queued"
              : next === Step.Decide
                ? "approval"
                : next === Step.Done
                  ? "finished"
                  : "working";
          const caption = job && state === "finished" ? scene.outcomes[job.choice] : copy[state];
          return (
            <Button
              key={scene.kind}
              variant="ghost"
              size="lg"
              aria-pressed={i === play.index}
              data-state={state}
              onClick={() => demo.select(i)}
              aria-label={`${scene.title} · ${scene.reference} · ${caption}`}
            >
              <Icon name={scene.kind} />
              <span className="task-name">
                <strong>{scene.title}</strong>
                <span>{scene.label}</span>
                <small>
                  {scene.reference} · {people[scene.lead].name}
                </small>
              </span>
              <span className="task-state">
                <Icon
                  name={state === "finished" ? "done" : state === "approval" ? "wait" : "clock"}
                />
                {caption}
              </span>
            </Button>
          );
        })}
      </fieldset>
      <div className="queue-results">
        <span>{copy.progress}</span>
        <strong>
          {count} / {list.length}
        </strong>
        <div aria-hidden="true">
          {list.map((job, i) => (
            <i key={job.kind} data-done={queue[i]?.step === Step.Done} />
          ))}
        </div>
      </div>
    </div>
  );
}

function Simulation({ demo }: { demo: DemoState }) {
  const { language, play, copy, panel } = demo;
  const intro = page[language];
  const { step, manual, paused } = play;
  const done = step === Step.Done;
  const running = !manual && !paused && !done;
  return (
    <div ref={demo.host} className="simulation" data-panel={panel}>
      <div className="toolbar">
        <div className="company">
          <h2>{intro.company}</h2>
          <span>{intro.industry}</span>
          <small>{intro.simulation}</small>
        </div>
        <div className="controls">
          <Button variant="ghost" size="lg" onClick={demo.toggle}>
            <Icon name={running ? "pause" : done ? "replay" : "play"} />
            {running ? copy.pause : done ? copy.replay : manual ? copy.watch : copy.resume}
          </Button>
          <Button variant="default" size="lg" className="try" onClick={demo.compose}>
            <Icon name="edit" />
            {copy.try}
          </Button>
        </div>
      </div>
      <div className="workspace">
        <Queue demo={demo} />
        <fieldset className="panels">
          <legend className="sr-only">{copy.tools}</legend>
          {(["chat", "computer", "memory"] as const).map((name) => (
            <Button
              key={name}
              variant="ghost"
              size="lg"
              aria-pressed={panel === name}
              onClick={() => demo.show(name)}
            >
              <Icon name={name} />
              {copy[name]}
              {demo.unread(name) && (
                <span className="unread">
                  <span className="sr-only"> · {copy.updated}</span>
                </span>
              )}
            </Button>
          ))}
        </fieldset>
        <Chat key={demo.scene.kind} demo={demo} language={language} />
        <Workspace demo={demo} />
      </div>
    </div>
  );
}
