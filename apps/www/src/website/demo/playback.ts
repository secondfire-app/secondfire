import { useTimeout } from "@secondfire/chat-ui/hooks";
import { useEffect, useRef, useState } from "react";
import type { Language } from "../copy";
import { people } from "../copy";
import { answerFor, taskFor } from "./intent";
import { labels } from "./labels";
import type { Scene } from "./scenes";
import { scenes } from "./scenes";

export enum Step {
  Draft,
  Request,
  Start,
  Ask,
  Memory,
  Check,
  Reply,
  Decide,
  Answer,
  Done,
}

export type Panel = "chat" | "computer" | "memory";
type Choice = 0 | 1;
type Play = {
  index: number;
  step: Step;
  manual: boolean;
  paused: boolean;
  request: string;
  draft: string;
  choice: Choice;
  feedback?: string;
  history: { question: string; reply: string; at: "beforeResult" | "afterResult" }[];
  seen: Partial<Record<Panel, Step>>;
  panel?: Panel;
};

function begin(index: number, scene: Scene, manual: boolean, step = Step.Request): Play {
  return {
    index,
    manual,
    step,
    paused: false,
    choice: 0,
    history: [],
    seen: {},
    request: scene.request,
    draft: step === Step.Draft ? scene.request : "",
  };
}

function status(scene: Scene, step: Step, language: Language) {
  if (step === Step.Draft || step === Step.Done) return "";
  const copy = labels[language];
  if (step >= Step.Ask && step <= Step.Check) return `${copy.waiting} ${people[scene.peer].name}`;
  if (step === Step.Decide) return copy.you;
  return `${copy.atWork} · ${scene.title}`;
}

// Only the guided replay supplies an example decision.
function delay(play: Play, reduced: boolean) {
  const { step, manual, paused } = play;
  if (paused || step === Step.Done || step === Step.Draft || (manual && step === Step.Decide))
    return null;
  if (manual) return reduced ? 0 : 490;
  return [0, 1600, 2600, 2200, 2500, 2450, 3500, 5600, 1350][step]!;
}

export function useDemo(language: Language) {
  const list = scenes[language];
  const copy = labels[language];
  const host = useRef<HTMLDivElement>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [viewing, setViewing] = useState(false);
  const [watching, setWatching] = useState(true);
  const [visible, setVisible] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const [reduced, setReduced] = useState(true);
  const [index, setIndex] = useState(0);
  const [queue, setQueue] = useState<Record<number, Play>>(() => ({
    0: begin(0, list[0]!, true, Step.Decide),
  }));
  const play = queue[index]!;
  const { step, manual, paused } = play;
  function setPlay(next: Play) {
    setIndex(next.index);
    setQueue((items) => ({ ...items, [next.index]: next }));
  }
  const scene = list[index]!;
  const customerIndex = list.findIndex((job) => job.kind === "customer");
  function phoneChoice(choice?: Choice) {
    const next = begin(customerIndex, list[customerIndex]!, true, Step.Decide);
    setQueue((items) => ({
      ...items,
      [customerIndex]:
        choice === undefined
          ? next
          : {
              ...(items[customerIndex] ?? next),
              step: Step.Done,
              choice,
              manual: true,
              draft: "",
              feedback: undefined,
            },
    }));
  }
  function note(id: number, task = index) {
    const source = list[task]!;
    return notes[`${task}-${id}`] ?? (id === source.lead ? source.memory : source.peerMemory);
  }
  function saveNote(id: number, text: string, task = index) {
    setNotes((current) => ({ ...current, [`${task}-${id}`]: text }));
  }
  function focusDraft() {
    // Let navigation and React finish switching the active panel before moving keyboard focus.
    requestAnimationFrame(() => composer.current?.focus());
  }
  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const element = host.current!;
    // Suspend playback while the visitor scrolls past the workspace.
    let inView = false;
    let scrolling = false;
    const observer = new IntersectionObserver(
      ([entry]) => {
        inView = entry!.isIntersecting;
        setVisible(inView && !scrolling);
      },
      { rootMargin: "-120px 0px" },
    );
    function scrollStart() {
      scrolling = true;
      if (inView) setVisible(false);
    }
    function scrollEnd() {
      scrolling = false;
      if (inView) setVisible(true);
      document.addEventListener("scroll", scrollStart, { passive: true, once: true });
    }
    if ("onscrollend" in document) {
      scrollEnd();
      document.addEventListener("scrollend", scrollEnd);
    }
    function visibility() {
      setWatching(!document.hidden);
    }
    document.addEventListener("visibilitychange", visibility);
    visibility();
    observer.observe(element);
    function motionChanged() {
      setReduced(motion.matches);
      if (motion.matches)
        setQueue((items) =>
          Object.fromEntries(
            Object.entries(items).map(([id, job]) => [
              id,
              job.manual ? job : { ...job, paused: true },
            ]),
          ),
        );
    }
    function navigate() {
      const hash = location.hash.slice(1);
      const target = list.findIndex((job) => job.kind === hash);
      if (target >= 0) setPlay(begin(target, list[target]!, true, Step.Decide));
      else if (hash === "try") {
        setPlay(begin(0, list[0]!, true, Step.Draft));
        focusDraft();
      } else if (hash === "watch") setPlay(begin(0, list[0]!, false));
    }
    // A second visit to the same anchor does not fire hashchange.
    function revisit(event: MouseEvent) {
      if (!(event.target instanceof Element) || event.ctrlKey || event.metaKey || event.shiftKey)
        return;
      const link = event.target.closest("a");
      if (link?.hash && link.hash === location.hash) navigate();
    }
    motionChanged();
    navigate();
    motion.addEventListener("change", motionChanged);
    window.addEventListener("hashchange", navigate);
    document.addEventListener("click", revisit);
    return () => {
      observer.disconnect();
      document.removeEventListener("scroll", scrollStart);
      document.removeEventListener("scrollend", scrollEnd);
      document.removeEventListener("visibilitychange", visibility);
      motion.removeEventListener("change", motionChanged);
      window.removeEventListener("hashchange", navigate);
      document.removeEventListener("click", revisit);
    };
  }, [list]);

  // A submitted answer still completes if the mobile keyboard scrolls the chat out of view.
  const wait = (manual || visible) && watching ? delay(play, reduced) : null;
  useTimeout(() => setPlay({ ...play, step: step + 1 }), wait, play);
  const peerActive = step >= Step.Ask && step <= Step.Check;
  const panel = viewing
    ? "computer"
    : (play.panel ??
      (manual || reduced
        ? "chat"
        : step === Step.Memory
          ? "memory"
          : step === Step.Check
            ? "computer"
            : "chat"));
  function unread(name: Panel) {
    if (!manual || name === panel) return false;
    const updated =
      name === "memory"
        ? Step.Memory
        : step === Step.Done
          ? Step.Done
          : name === "computer"
            ? Step.Check
            : Step.Decide;
    return step >= updated && (play.seen[name] ?? Step.Draft) < updated;
  }
  function select(next: number) {
    setPlay(queue[next] ?? begin(next, list[next]!, true, Step.Decide));
  }
  function compose() {
    setPlay(begin(index, scene, true, Step.Draft));
    focusDraft();
  }
  function toggle() {
    if (manual || step === Step.Done)
      setPlay({ ...begin(index, scene, false), choice: play.choice });
    else setPlay({ ...play, paused: !paused, panel: paused ? undefined : panel });
  }
  function choose(choice: Choice, next: Panel = "chat") {
    setPlay({
      ...play,
      choice,
      step: Step.Done,
      manual: true,
      draft: "",
      paused: false,
      feedback: undefined,
      panel: next,
    });
  }
  function send() {
    const request = play.draft.trim();
    if (!request) return;
    const text = request.toLowerCase().replace(/[.!?]+$/, "");
    if (/memori|ricord|remember|memory/.test(text)) {
      const id = text.includes(people[scene.peer].name.toLowerCase()) ? scene.peer : scene.lead;
      setPlay({
        ...play,
        paused: !manual,
        draft: "",
        feedback: undefined,
        history: [
          ...play.history,
          {
            question: request,
            reply: `${copy.note} ${people[id].name} · ${note(id)}`,
            at: step === Step.Done ? "afterResult" : "beforeResult",
          },
        ],
      });
      return;
    }
    // A reply mentioning the current document is still a reply, never a new task.
    if (step === Step.Decide) {
      const choice = answerFor(request, scene);
      if (choice !== undefined) return choose(choice);
      setPlay({ ...play, paused: true, feedback: copy.retry });
      return;
    }
    const kind = taskFor(text);
    const task = list.findIndex((item) => item.kind === kind);
    if (task >= 0) {
      setPlay({ ...begin(task, list[task]!, true), request });
      return;
    }
    setPlay({ ...play, paused: !manual, feedback: copy.fallback });
  }
  function pause() {
    if (!manual && !paused) setPlay({ ...play, paused: true, panel });
  }
  return {
    language,
    host,
    composer,
    unread,
    play,
    queue,
    phoneChoice,
    customerIndex,
    scene,
    list,
    copy,
    panel,
    peerActive,
    reduced,
    moving: visible && !reduced && wait !== null,
    status: step === Step.Done ? copy.finished : status(scene, step, language),
    select,
    compose,
    toggle,
    choose,
    send,
    note,
    saveNote,
    show: (next: Panel) =>
      setPlay({
        ...play,
        panel: next,
        seen: { ...play.seen, [panel]: step },
        paused: !manual || play.paused,
      }),
    edit: (draft: string) =>
      setPlay({
        ...play,
        draft,
        paused: !manual,
        feedback: undefined,
        panel: "chat",
      }),
    pause,
    viewing,
    openComputer: () => {
      pause();
      setViewing(true);
    },
    closeComputer: () => {
      setViewing(false);
      if (manual) setPlay({ ...play, seen: { ...play.seen, computer: step } });
    },
  };
}

export type DemoState = ReturnType<typeof useDemo>;
