import {
  createHeardSpeech,
  createInterimBargeIn,
  INTERIM_BARGE_IN_MS,
  isCallBargeIn,
  newClientId,
  recognitionLocaleTag,
} from "@secondfire/core";
import { Platform } from "react-native";
import type { ApiRequestContext } from "../api/api";
import { rpc } from "../api/api";
import { deviceLanguage, getActiveUiLocale } from "../i18n/i18n";
import type { CallState } from "./call-state";

import {
  detectorMic,
  dictationReleased,
  ordinaryMic,
  turnCapturePolicy,
} from "./microphone-handoff-secondfire";

const MAX_RESTARTS = 2;
const SILENCE_MS = 1_200;

type Event = { id: string } & (
  | { kind: "ready"; route: string; echoCancelled: boolean }
  | { kind: "speech" | "lost" }
  | { kind: "words"; text: string; final: boolean }
);

type TurnAudio = {
  startTurnCapture(id: string, locale: string): void;
  recognizeTurn(id: string): void;
  stopTurnCapture(id: string): Promise<void>;
  addListener(name: "onTurnSpeech", receive: (event: Event) => void): { remove(): void };
};

async function turnAudio() {
  if (Platform.OS !== "ios") return null;
  const { requireOptionalNativeModule } = await import("expo-modules-core");
  return requireOptionalNativeModule<TurnAudio>("RakazoLiveAudio");
}

export type Playback = (text: string, cue: boolean) => (() => void) | undefined;

type Host = {
  state(): CallState | null;
  cut(exchanges: CallState["exchanges"]): void;
  finish(text: string): void;
  lost(): void;
};

const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** A playback owns its listener until silence, unless the caller has taken the floor. */
export function turnInterruption(host: Host) {
  const heard = createHeardSpeech();
  let active: AbortController | undefined;
  let interrupted = false;

  function stop() {
    active?.abort();
    active = undefined;
    interrupted = false;
  }

  async function listen(
    signal: AbortSignal,
    line: string,
    cue: boolean,
    messageId: string | undefined,
    requestContext: ApiRequestContext,
  ) {
    const audio = await turnAudio();
    if (
      !audio?.startTurnCapture ||
      !audio.recognizeTurn ||
      !audio.stopTurnCapture ||
      signal.aborted
    )
      return;
    const status = await rpc("aiConsent/status", { uses: ["voice"] }, { requestContext, signal });
    if (signal.aborted || status.recipients.some((r) => r.use === "voice" && !r.allowed)) return;
    const locale = recognitionLocaleTag(getActiveUiLocale(), await deviceLanguage());
    if (signal.aborted) return;
    if (!(await dictationReleased()) || signal.aborted) return;
    if (ordinaryMic.busy && !(await ordinaryMic.released())) return;
    if (detectorMic.busy && !(await detectorMic.released())) return;
    if (signal.aborted || ordinaryMic.busy || detectorMic.busy) return;
    let id = "";
    let restarts = 0;
    let release: (() => void) | undefined;
    let ready = false;
    let recognizing = false;
    let deadline = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (text: string) => {
      const wasCut = interrupted;
      stop();
      if (wasCut) host.finish(text);
    };
    const cut = () => {
      const state = host.state();
      if (!state || state.muted || signal.aborted || interrupted) return;
      interrupted = true;
      host.cut(
        cue && state.phase !== "speaking"
          ? state.exchanges
          : heard.cut(state.exchanges, cue ? undefined : messageId),
      );
    };
    const interim = createInterimBargeIn(cut);
    function start(native: TurnAudio) {
      id = newClientId();
      ready = recognizing = false;
      release = detectorMic.hold();
      native.startTurnCapture(id, locale);
    }
    function close(native: TurnAudio) {
      clearTimeout(timer);
      interim.clear();
      if (!release) return;
      const done = release;
      release = undefined;
      const closing = id;
      id = "";
      void Promise.resolve(native.stopTurnCapture(closing)).then(done, () => {
        // An unconfirmed stop must never open the microphone for a second engine.
      });
    }
    const retry = async () => {
      close(audio);
      if (restarts++ >= MAX_RESTARTS || !(await detectorMic.released())) return;
      if (!signal.aborted && !ordinaryMic.busy && !detectorMic.busy) start(audio);
    };
    const listener = audio.addListener("onTurnSpeech", (event) => {
      const state = host.state();
      if (!state || signal.aborted || state.muted || event.id !== id) return;
      switch (event.kind) {
        case "lost": {
          const wasCut = interrupted;
          stop();
          if (wasCut) host.lost();
          return;
        }
        case "ready":
          ready = event.echoCancelled && ["headphones", "speaker"].includes(event.route);
          if (!ready) stop();
          return;
        case "speech":
          if (ready && !recognizing) {
            recognizing = true;
            deadline = Date.now() + SILENCE_MS;
            timer = setTimeout(() => void retry(), SILENCE_MS);
            audio.recognizeTurn(id);
          }
          return;
        case "words": {
          if (!recognizing) return;
          const text = event.text.trim();
          const words = normalize(text);
          const matches = ` ${normalize(line)} `.includes(` ${words} `);
          const caller = isCallBargeIn(text) && (!matches || !words.includes(" "));
          const settle = () => {
            if (caller) cut();
            if (signal.aborted) return;
            if (!interrupted) void retry();
            else finish(caller ? text : "");
          };
          clearTimeout(timer);
          interim.hear(caller && !event.final ? text : "");
          if (caller && !words.includes(" ") && !interrupted && (matches || !event.final)) {
            // Let the next words disambiguate a stop that also occurs in the bot's line.
            timer = setTimeout(() => {
              if (event.final) return settle();
              cut();
              if (!signal.aborted) timer = setTimeout(settle, SILENCE_MS - INTERIM_BARGE_IN_MS);
            }, INTERIM_BARGE_IN_MS);
          } else if (event.final || (!interrupted && matches && words.includes(" "))) settle();
          else {
            // Revisions of the same background noise must not extend capture indefinitely.
            const wait = caller || interrupted ? SILENCE_MS : Math.max(0, deadline - Date.now());
            timer = setTimeout(settle, wait);
          }
        }
      }
    });
    signal.addEventListener(
      "abort",
      () => {
        listener.remove();
        close(audio);
      },
      { once: true },
    );
    start(audio);
  }

  return {
    stop,
    clear() {
      stop();
      heard.clear();
    },
    get interrupted() {
      return interrupted;
    },
    takeCut: heard.takeCut,
    playback(
      line: string,
      cue: boolean,
      messageId: string | undefined,
      context?: ApiRequestContext,
    ) {
      const state = host.state();
      if (!turnCapturePolicy.enabled || !state || state.muted || !context || interrupted) return;
      stop();
      if (!cue) heard.starts(state.exchanges, line);
      const controller = new AbortController();
      active = controller;
      void listen(controller.signal, line, cue, messageId, context).catch(() => {
        if (!controller.signal.aborted) stop();
      });
      return () => {
        if (active === controller && !interrupted) stop();
      };
    },
  };
}
