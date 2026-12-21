import type { MobileMessage, MobileSnapshot } from "../api/mobile-types";
import type { DictationGiveUp } from "../voice/dictation";
import type { VoiceClip } from "../voice/voice-clip";
import type { CallCue } from "./call-sounds";
import type { LiveVoiceClient, MobileLiveVoiceHost } from "./live-voice-client";

/** What one microphone session reports back: a running guess, then the finished turn. */
export type DictationHandlers = {
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onGiveUp: (reason: DictationGiveUp) => void;
};

/** Everything that touches the device or the server, so the loop stays testable. */
export type CallDeps = {
  /** On-device dictation for one turn. False when the device cannot recognise speech. */
  dictate: (
    handlers: DictationHandlers,
    signal: AbortSignal,
    localOnly?: boolean,
  ) => Promise<boolean>;
  /** Rechecks the call's thread before choosing a microphone path in the pilot. */
  localOnly?: (botId: string, signal: AbortSignal) => Promise<boolean>;
  /**
   * Fallback when the device cannot: record a clip and send it to the voice provider. Asks for
   * voice data sharing first, so it can throw AiConsentBlocked before the microphone opens.
   */
  record: (signal: AbortSignal) => Promise<VoiceClip | null>;
  transcribe: (clip: VoiceClip, signal: AbortSignal) => Promise<string>;
  /** Resolves with the run the message started, so only that run's reply is spoken. */
  send: (botId: string, text: string, clientNonce: string) => Promise<string | undefined>;
  /** Answers the open question the bot's waiting run asked. */
  answer: (
    botId: string,
    ask: { runId: string; messageId: string; answer: string },
    clientNonce: string,
  ) => Promise<void>;
  /** Steers the run that is still working. */
  followUp: (botId: string, text: string, clientNonce: string) => Promise<void>;
  finishTurnTiming?: () => void;
  /** Tells the server the caller hung up, so it files the call marker and the wrap-up run. */
  endCall: (botId: string, callId: string, durationSeconds: number) => Promise<void>;
  /** Says `text` immediately, or queues it after the current sentence during a streamed reply. */
  speak: (botId: string, text: string, queue?: boolean) => Promise<void>;
  /** Cuts the reply off when the call ends. */
  stopSpeaking: () => void;
  /** The opening cue as the call starts, the closing one once the caller's turn is heard. */
  cue: (cue: CallCue) => Promise<void>;
  audio: (active: boolean) => Promise<void>;
  /** The soft sound while the bot works on a turn: loaded at call start, freed at hang-up. */
  waitSound: (action: "preload" | "start" | "stop" | "release") => void;
  watch: (
    botId: string,
    onReply: (messageId: string, text: string, runId?: string) => void,
    onCallEnded: (ended: CallEnded) => void,
    /** Every thread update, with any reply delivered just after it. */
    onThread: (thread: MobileSnapshot, nextReply?: MobileMessage) => void,
  ) => () => void;
  /** Opens a full-duplex live speech-to-speech session when supported by the native build. */
  startLive?: (host: MobileLiveVoiceHost) => LiveVoiceClient;
  /** Says why a live call is over, once its screen has closed. */
  showError: (message: string) => void;
};

/** What the bot's own `end_call` carries: the call it ends and the goodbye to speak. */
export type CallEnded = { callId?: string; farewell?: string };
