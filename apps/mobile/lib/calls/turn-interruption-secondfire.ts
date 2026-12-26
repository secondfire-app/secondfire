import {
  createHeardSpeech,
  createInterimBargeIn,
  isCallBargeIn,
  newClientId,
  recognitionLocaleTag,
} from "@rakazo/core";
import { Platform } from "react-native";
import type { ApiRequestContext } from "../api/api";
import { rpc } from "../api/api";
import { deviceLanguage, getActiveUiLocale } from "../i18n/i18n";
import type { CallState } from "./call-state";

type Event = { id: string } & (
  | { kind: "ready"; route: string; echoCancelled: boolean }
  | { kind: "speech" | "lost" }
  | { kind: "words"; text: string; final: boolean }
);

type TurnAudio = {
  startTurnCapture(id: string, locale: string): void;
  recognizeTurn(id: string): void;
  stopTurnCapture(id: string): void;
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
    const id = newClientId();
    let ready = false;
    let recognizing = false;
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
            audio.recognizeTurn(id);
          }
          return;
        case "words": {
          if (!recognizing) return;
          const text = event.text.trim();
          // Even two words of the current line can leak through, below the shared echo minimum.
          const caller =
            isCallBargeIn(text) && !` ${normalize(line)} `.includes(` ${normalize(text)} `);
          const settle = () => {
            if (caller) cut();
            if (!signal.aborted) finish(caller ? text : "");
          };
          clearTimeout(timer);
          if (event.final) settle();
          else {
            interim.hear(caller ? text : "");
            // On-device recognition can wait indefinitely for the end of the audio stream.
            if (caller || interrupted) timer = setTimeout(settle, 1_200);
          }
        }
      }
    });
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        interim.clear();
        listener.remove();
        audio.stopTurnCapture(id);
      },
      { once: true },
    );
    audio.startTurnCapture(id, locale);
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
      if (!state || state.muted || !context || interrupted) return;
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
