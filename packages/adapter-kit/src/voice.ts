import type { VoiceAccountErrorCode } from "@secondfire/contracts";

export interface VoiceListOptions {
  language?: string;
  /** Keep only provider-standard voices when the provider distinguishes them from community uploads. */
  standardOnly?: boolean;
  model?: string;
  realtimeModel?: string;
  confirmedOnly?: boolean;
  realtime?: boolean;
}

export interface VoiceInfo {
  id: string;
  label: string;
  description?: string;
  /** Display name of the voice author or maintainer, when reported by the provider. */
  author?: string;
  /** True for provider-standard voices and false for community uploads, when known. */
  standard?: boolean;
}

export interface VoiceModelInfo {
  id: string;
  label: string;
}

/** Provider evidence only; no transcript, audio or credentials. */
export interface LiveVoiceUsage {
  model: string;
  estimatedMicros: number;
  inputAudioTokens: number;
  inputTextTokens: number;
  inputImageTokens: number;
  cachedTokens: number;
  outputAudioTokens: number;
  outputTextTokens: number;
  transcriptionMicros: number;
}

export interface VoiceUsage {
  live?: LiveVoiceUsage;
  model: string;
  unit: "characters" | "seconds" | "tokens";
  units: number;
  inputTokens?: number;
  outputTokens?: number;
  inputAudioTokens?: number;
  inputTextTokens?: number;
}

export interface SpeechClip {
  providerRequestId?: string;
  usage?: VoiceUsage;
  bytes: Uint8Array;
  mimeType: "audio/mpeg" | "audio/wav" | "audio/ogg";
  /** The voice actually used, when the provider substituted one for the requested voice. */
  voiceId?: string;
}

export interface VoiceCapabilities {
  catalog: boolean;
  synthesize: boolean;
  transcribe: boolean;
  /** The provider can filter its listed voices by language. */
  languages?: boolean;
  /** The provider distinguishes provider-standard voices from community uploads and can filter to standard ones. */
  standardVoices?: boolean;
  /** The provider can hold a live speech-to-speech session; see `openRealtimeSession`. */
  realtime?: boolean;
}

/** A function the realtime model may call during a session. */
export interface RealtimeVoiceTool {
  name: string;
  description: string;
  /** JSON Schema for the arguments object. */
  parameters: Record<string, unknown>;
}

/** Wire audio format for a realtime session: G.711 μ-law 8 kHz (phone lines) or PCM16 24 kHz (in-app). */
export type RealtimeAudioFormat = "pcmu_8k" | "pcm16_24k";

export type RealtimeVoiceEvent =
  /**
   * Base64 audio in the session's `audioFormat` to play. A session that leaves out the silence
   * between sentences says with `pauseMs` how much of it came before this chunk, up to a second.
   */
  | { type: "audio"; payload: string; itemId?: string; pauseMs?: number }
  /** The far end started talking: stop playing what is queued. */
  | { type: "speech_started"; audioStartMs?: number; itemId?: string }
  | { type: "speech_partial"; delta: string }
  /**
   * Sent by a session that `delegates` whenever new words of the far end arrive, ahead of the
   * `transcript` they end up in. Unlike `speech_started` it leaves playback alone.
   */
  | { type: "party_speaking" }
  /**
   * A finished line of speech: the model's own (`agent`) or the far end's (`party`). `relayed`
   * marks the model reading out a result it was handed with `toolResult`.
   */
  | {
      type: "transcript";
      speaker: "agent" | "party";
      text: string;
      relayed?: boolean;
      itemId?: string;
      currentFinal?: boolean;
    }
  | {
      type: "tool_call";
      currentResponse?: boolean;
      /** Aborts if the provider withdraws this pending call. */
      signal?: AbortSignal;
      callId: string;
      name: string;
      arguments: string;
    }
  /**
   * The model handed the caller's latest words to the application, which answers with
   * `toolResult`. It follows the `transcript` of those words, when there were any.
   */
  | { type: "delegation"; callId: string }
  // SECONDFIRE: phone-agent-voices
  /** The model chose to say nothing this turn. */
  | { type: "turn_skipped" }
  /**
   * The introduction begins for someone who has not heard it. Sent again with `sound` once the
   * provider has declared its sound complete and all of it was handed over.
   */
  | { type: "introduction"; sound?: { itemId: string; bytes: number } } // SECONDFIRE: phone-agent-voices
  /** Whoever listened is leaving. Nothing is said until somebody else speaks. */
  | { type: "listener_left" } // SECONDFIRE: phone-agent-voices
  /**
   * The session ended; `error` says why when it was not closed on purpose, and `renewable` that a
   * new session, told what was said so far in `delegation.context`, can go on with the call.
   */
  | { type: "closed"; error?: string; renewable?: boolean }
  /**
   * Where a credit-charged call ends because its credits allow no more; none clears an earlier
   * one, as when a top-up lets the call go on. Sent by the application, not a provider.
   */
  | { type: "time_limit"; endsAt?: string };

// SECONDFIRE: phone-agent-voices
export interface PhoneAgentSession {
  id: string;
  provider: string;
  apiKey: string;
  language: string;
  /** Where its conversation opens, when that was asked for before dialing. */
  address?: { url: string; expiresAt: number };
  /**
   * Said word for word to everyone who comes on the line, by a session that has `introduce`.
   * Nothing else is heard or done until `introduced`. Then the agent asks `question`.
   */
  opening?: {
    text: string;
    /** The parts it cannot do without. */
    required: string[];
    question: string;
    /** Whether whoever listens now has heard it. On hold, or once they `left`, nobody listens. */
    listener: "new" | "told" | "held" | "left";
    /** What the other person said to an introduction that was never finished. */
    heard?: string[];
  };
  /** The call's instructions as they are now, for a conversation that opens again. */
  instructions?: () => Promise<string>;
}

export interface RealtimeVoiceSessionRequest {
  // SECONDFIRE: live-speed
  cacheWait?: (
    voice: string,
    language: string,
    line: string,
    render: () => Promise<string | undefined>,
  ) => Promise<string | undefined>;
  botName?: string; // SECONDFIRE: continuous-voice
  // SECONDFIRE: phone-agent-voices
  /** The agent stored for this phone call, and the connection it was made with. */
  phoneAgent?: PhoneAgentSession;
  apiKey: string;
  /** Without one, the adapter uses its default realtime model. */
  model?: string;
  voiceId?: string;
  instructions: string;
  tools: RealtimeVoiceTool[];
  /**
   * Prior conversation, which never prompts a reply. A session that can speak unprompted takes it
   * only once the far end speaks, where the provider allows that.
   */
  initialHistory?: string;
  /** BCP-47 language the call is expected in, as a transcription hint. */
  language?: string;
  /** Audio format both ways; defaults to `pcmu_8k` for phone lines. */
  audioFormat?: RealtimeAudioFormat;
  /**
   * For a model that hands work over with `delegation` events and takes no `tools`; refused by
   * such a model when missing. `instructions` replaces the request's own, and `context` carries
   * per-call facts, such as the current time, outside that stable text.
   */
  delegation?: { instructions: string; context?: string };
  /** Replace the current display line. Previews never represent a completed utterance. */
  onCaption?: (speaker: "party" | "agent", text: string) => void;
  /** Called for each event, in order. */
  onEvent: (event: RealtimeVoiceEvent) => void;
  signal?: AbortSignal;
}

/** A live speech-to-speech session with a realtime model. */
export interface RealtimeVoiceSession {
  readonly waitClip?: Promise<string | undefined>; // SECONDFIRE: live-speed
  readonly stopWorkOnEnd?: boolean; // SECONDFIRE: continuous-voice
  // SECONDFIRE: phone-agent-voices
  /** It says nothing until a pending tool call is answered. */
  readonly quietDuringTools?: boolean;
  /** Says the introduction from its start, to whoever is on the line now. */
  introduce?(): void;
  /** They heard all of it. Returns its words, when the provider has given them. */
  introduced?(): string | undefined;
  // SECONDFIRE: call-answer
  /** Nothing but the one answer to a tool call makes it speak. */
  readonly speaksOncePerCall?: boolean;
  // SECONDFIRE: tool-calls-once
  /** A tool call it reports again waits for its result again. */
  readonly awaitsRepeatedCalls?: boolean;
  /** The language it is set to speak. Missing when it follows the caller. */
  readonly language?: string;
  /** Available after close when the provider reported priced turns. */
  liveUsage?(): LiveVoiceUsage | undefined;
  /** The model sends `delegation` events, and takes any number of results for each. */
  readonly delegates?: boolean;
  /** The adapter already loaded initialHistory. Do not append it again. */
  readonly historySeeded?: boolean;
  /** Base64 audio in the session's `audioFormat` from the caller. Returns false if dropped. */
  appendAudio(payload: string, boundedReplay?: boolean): boolean;
  /** Signal the end of caller audio and allow final transcription events before closing. */
  finishInput?(): Promise<void>;
  /** Stop the current reply before preparing a typed request. */
  interrupt?(): void;
  /** Add user input or untrusted context without elevating it to system instructions. */
  appendImage?(jpeg: string): void;
  /** True once the transport has queued the text and any requested reply. */
  appendText?(text: string, respond: boolean): boolean;
  /** Adds text the model reads as an instruction from its operator, then lets it reply. */
  instruct(text: string): void;
  /** Answers a `tool_call` or `delegation`; `respond` lets the model speak after reading it. */
  toolResult(callId: string, output: string, respond: boolean): void;
  /** Reports any unfinished `transcript` before it returns, then ends the session. */
  close(): Promise<void>;
}

export interface VoiceVerifyResult {
  ok: boolean;
  message?: string;
  /** Set when the provider refused the account, as a request with the key would be. */
  code?: VoiceAccountErrorCode;
}

export interface VoiceSynthesizeRequest {
  text: string;
  voiceId: string;
  apiKey: string;
  /**
   * Connection speech model, for providers whose catalog entry sets `speechModel`. Without
   * one, each adapter uses its own default.
   */
  model?: string;
  signal?: AbortSignal;
}

export interface VoiceTranscribeRequest {
  model?: string;
  audio: Uint8Array;
  mimeType: string;
  apiKey: string;
  /**
   * Language of the recording, as a BCP-47 tag or an ISO 639-1 code. Providers treat it
   * as a hint: Fish Audio guesses when it is missing, and a wrong guess turns speech in
   * one language into lookalike words of another.
   */
  language?: string;
  signal?: AbortSignal;
}
