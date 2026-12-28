import type { LiveSound, LiveVoiceClientMessage } from "@secondfire/contracts/voice-live";

// Older servers send plain audio. Never report a playback against a guessed turn.
export function liveSound(
  send: (event: Extract<LiveVoiceClientMessage, { type: "sound" }>) => void,
) {
  let current: { sound: LiveSound; received: number; started: boolean; voice?: number } | undefined;
  let lastVoice: number | undefined;
  let turn: string | undefined;
  let voice: number | undefined;
  return {
    voiced() {
      lastVoice = performance.now();
    },
    received(sound?: LiveSound) {
      if (!sound) return;
      if (turn !== sound.key) {
        turn = sound.key;
        voice = lastVoice;
        lastVoice = undefined;
      }
      current = { sound, received: performance.now(), started: false, voice };
    },
    started(leadMs?: number) {
      if (!current || current.started) return;
      current.started = true;
      const at = performance.now() + (leadMs ?? 0);
      send({
        type: "sound",
        sound: current.sound,
        event: leadMs === undefined ? "started" : "scheduled",
        delayMs: Math.round(at - current.received),
        ...(current.voice === undefined ? {} : { sinceVoiceMs: Math.round(at - current.voice) }),
      });
    },
    drained() {
      if (current?.sound.kind === "cue")
        send({
          type: "sound",
          sound: current.sound,
          event: "drained",
          delayMs: Math.round(performance.now() - current.received),
        });
      current = undefined;
    },
    cancel() {
      current = undefined;
    },
  };
}
