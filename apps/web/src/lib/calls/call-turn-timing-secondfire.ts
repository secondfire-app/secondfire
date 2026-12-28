import type { VoiceTiming } from "@secondfire/contracts";
import type { CallTurnTiming } from "@secondfire/core";
import { createCallTurnTiming } from "@secondfire/core";
import { bestEffort } from "@secondfire/logging/best-effort";
import { analyticsSurface } from "../platform/desktop.js";
import { createSpaceRpc } from "../query/rpc.js";
import type { DictationSnapshot } from "./dictation.js";
import { ENDPOINT_SILENCE_MS } from "./dictation.js";
import type { SpeechSnapshot } from "./tts.js";

let spaceId: string | null = null;
let mode: "regular" | "fallback" = "regular";
let turn: CallTurnTiming | undefined;

const timing = createCallTurnTiming((event) => {
  const report = async () =>
    createSpaceRpc(spaceId).analytics.voiceTiming({ ...event, surface: analyticsSurface() });
  void bestEffort("report voice timing", report());
});

/** The times of a call by turns, as the microphone and the voice report them. */
export const turnTiming = {
  /** A call starts taking turns, maybe after its live voice failed. */
  begin(space: string | null, wasLive: boolean | undefined): void {
    spaceId = space;
    mode = wasLive ? "fallback" : "regular";
  },
  dictation({ status, transcript }: DictationSnapshot): void {
    if (status === "listening" && transcript) timing.heard();
    if (status !== "transcribing") return;
    timing.heard(ENDPOINT_SILENCE_MS);
    timing.transcribing();
  },
  transcribed: timing.transcribed,
  sent(message: () => VoiceTiming["turn"]): void {
    turn = timing.sent(mode, message);
  },
  cue(): void {
    turn?.mark("cueStartMs");
  },
  speech({ status, error }: SpeechSnapshot): void {
    if (error) turn?.finish("error");
    if (status === "idle") return;
    turn?.mark("replyReadyMs");
    if (status !== "speaking") return;
    turn?.mark("playbackStartMs");
    turn?.finish("playing");
  },
  /** The turn could not be sent. */
  failed(): void {
    turn?.finish("error");
  },
  /** The call is over: nothing of it stays for the next one. */
  end(): void {
    turn?.finish("ended");
    turn = undefined;
    timing.clear();
  },
};
