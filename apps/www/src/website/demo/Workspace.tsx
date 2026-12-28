import { Button } from "@secondfire/ui-web/components/ui/button";
import { useEffect, useRef, useState } from "react";
import { people } from "../copy";
import { Computer } from "./Computer";
import { Avatar, Icon } from "./Identity";
import type { DemoState } from "./playback";
import { Step } from "./playback";

export function Note({
  demo,
  id,
  active,
  task,
}: {
  demo: DemoState;
  id: 0 | 1 | 2;
  active: boolean;
  task?: number;
}) {
  const { copy } = demo;
  const name = people[id].name;
  const text = demo.note(id, task);
  const [draft, setDraft] = useState<string>();
  const edit = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const editing = draft !== undefined;
  const changed = useRef(false);
  useEffect(() => {
    if (editing) input.current?.focus({ preventScroll: true });
    else if (changed.current) edit.current?.focus({ preventScroll: true });
    changed.current = editing;
  }, [editing]);
  function close() {
    setDraft(undefined);
  }
  return (
    <div
      className="note"
      data-active={active}
      data-reading={task === undefined && active && demo.play.step === Step.Memory && demo.moving}
    >
      <Avatar id={id} size={23} />
      {draft === undefined ? (
        <p>
          <strong>{name}</strong> {text}
        </p>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (draft.trim()) {
              demo.saveNote(id, draft.trim(), task);
              close();
            }
          }}
        >
          <label>
            {copy.note} {name}
            <textarea
              ref={input}
              maxLength={140}
              rows={3}
              value={draft}
              onChange={(event) => setDraft(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") close();
              }}
            />
          </label>
          <Button type="submit" disabled={!draft.trim()}>
            {copy.save}
          </Button>
          <Button variant="ghost" onClick={close}>
            {copy.cancel}
          </Button>
        </form>
      )}
      <Button
        ref={edit}
        variant="ghost"
        size="icon"
        aria-label={`${copy.edit} · ${copy.note} ${name}`}
        hidden={draft !== undefined}
        onClick={() => {
          if (task === undefined) demo.pause();
          setDraft(text);
        }}
      >
        <Icon name="edit" />
      </Button>
    </div>
  );
}

export function Workspace({ demo }: { demo: DemoState }) {
  const { scene, peerActive, copy } = demo;
  const agent = peerActive ? scene.peer : scene.lead;
  return (
    <aside className="inspector">
      <Computer key={scene.label} demo={demo} agent={agent} />
      <section className="notes">
        <h3>
          <Icon name="memory" />
          {copy.memory}
        </h3>
        {[scene.lead, scene.peer].map((id) => (
          <Note key={`${scene.label}-${id}`} demo={demo} id={id} active={id === agent} />
        ))}
      </section>
    </aside>
  );
}
