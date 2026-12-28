import { t } from "@lingui/core/macro";
import type { SettingsScope } from "@secondfire/contracts";
import type { SpeechFeed } from "@secondfire/core";
import {
  createCallClips, // SECONDFIRE: call-answer
  createSpeechFeed,
  readVoiceAudio,
  readVoiceError,
  requestDeadline,
  toUtterances,
  VOICE_RESPONSE_TIMEOUT_MS,
  voiceRequestError, // SECONDFIRE: call-answer
  withAbort,
} from "@secondfire/core";
// SECONDFIRE: local-voice
import { getActiveUiLocale } from "../locale/i18n.js";
import { rpc, selectedSpaceId, withSpaceHeaders } from "../query/rpc.js";
import { errorText, voiceAccountErrorText } from "../query/user-error.js";
import { loadCallDeviceVoice } from "./call-device-voice-secondfire.js"; // SECONDFIRE: call-answer
import { speakOnDevice } from "./device-voice.js";
import { speechRate } from "./speech-rate-preference.js";

import { ensureVoiceConsent, invalidateVoiceConsent } from "./voice-consent.js";

export type SpeechStatus = "idle" | "preparing" | "speaking";

export interface SpeechSnapshot {
  status: SpeechStatus;
  botId?: string;
  messageId?: string;
  caption?: string;
  error?: string;
}

export interface SpeakOptions {
  // SECONDFIRE: local-voice
  threadId?: string;
  callId?: string;
  deviceVoice?: SpeechSynthesisVoice;
  onEndingSpeech?: () => void; // SECONDFIRE: local-voice
  spaceId?: string | null;
  /** Which copy of the voice settings to use; omitted means whichever applies in the space. */
  scope?: SettingsScope;
  voiceId?: string;
  botId?: string;
  messageId?: string;
}

const IDLE: SpeechSnapshot = { status: "idle" };

/** The failure when no voice is connected; callers can offer Voice settings for it. */
export function voiceNotReadyText(): string {
  return t`Add a voice provider key and pick a voice in Voice settings.`;
}
const SILENT_CLIP =
  "data:audio/wav;base64,UklGRsQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YaAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

type PlaybackEnd = "ended" | "stopped" | "blocked" | "failed";

/** A clip the browser would not play: autoplay blocked, or audio it cannot decode. */
class PlaybackError extends Error {
  constructor(readonly blocked: boolean) {
    super(t`Could not play that clip.`);
  }
}

export class Speaker {
  private snapshot: SpeechSnapshot = IDLE;
  private watchers = new Set<(s: SpeechSnapshot) => void>();
  private audio: HTMLAudioElement | null = null;
  private objectUrl: string | null = null;
  private settlePlayback: ((end: PlaybackEnd) => void) | null = null;
  private served: string | null = null;
  private feed: SpeechFeed | null = null;
  /** Texts the current feed has not finished saying. */
  private queued = 0;
  /** The message the speech under way reads, for the thread to show and stop it. */
  private messageId: string | undefined;
  // SECONDFIRE: local-voice
  private threadId: string | undefined;
  // SECONDFIRE: call-answer
  /** The line a call says while it waits: speech that follows it lets it end. */
  line: { beforeSpeech(): Promise<unknown> | undefined; stop(): void } | undefined;

  subscribe(fn: (s: SpeechSnapshot) => void): () => void {
    this.watchers.add(fn);
    fn(this.snapshot);
    return () => {
      this.watchers.delete(fn);
    };
  }

  get state(): SpeechSnapshot {
    return this.snapshot;
  }

  /** The voice the server used for the latest request, set only when it was not the one asked for. */
  get substitutedVoice(): string | null {
    return this.served;
  }

  private set(next: SpeechSnapshot) {
    this.snapshot = next;
    for (const watcher of [...this.watchers]) watcher(next);
  }

  isSpeaking(messageId?: string): boolean {
    if (this.snapshot.status === "idle") return false;
    return messageId ? this.snapshot.messageId === messageId : true;
  }

  stop() {
    this.line?.stop(); // SECONDFIRE: call-answer
    this.feed?.stop();
    this.feed = null;
    this.queued = 0;
    if (this.settlePlayback) this.settlePlayback("stopped");
    else this.teardownAudio();
    if (this.snapshot.status !== "idle" || this.snapshot.error) this.set(IDLE);
  }

  // SECONDFIRE: call-answer
  /** Drops the speech that waits for the line, which is still being heard. */
  private stopFeed() {
    this.feed?.stop();
    this.feed = null;
    if (this.snapshot.status !== "idle" || this.snapshot.error) this.set(IDLE);
  }

  unlock() {
    void loadCallDeviceVoice(); // SECONDFIRE: call-answer
    if (this.settlePlayback) return;
    const audio = this.element();
    audio.src = SILENT_CLIP;
    void audio.play().catch(() => undefined);
  }

  private element(): HTMLAudioElement {
    if (!this.audio) {
      this.audio = new Audio();
      // A speed picked while a clip plays applies to that clip at once.
      speechRate.subscribe(() => this.applySpeechRate());
    }
    return this.audio;
  }

  private applySpeechRate() {
    if (!this.audio) return;
    const rate = speechRate.get();
    // Loading a new source resets the rate to the default one, so set both.
    this.audio.defaultPlaybackRate = rate;
    this.audio.playbackRate = rate;
  }

  private teardownAudio() {
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute("src");
      this.audio.load();
    }
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
  }

  /** Resolves with this request's failure text; stopping or superseding it resolves with none. */
  speak(text: string, opts: SpeakOptions = {}): Promise<string | undefined> {
    // SECONDFIRE: call-answer
    if (this.line?.beforeSpeech()) this.stopFeed();
    else this.stop();
    this.served = null;
    return this.queue(text, opts);
  }

  /**
   * Says `text` once everything already queued has been said, as a call does with a reply it
   * speaks while the bot still writes it. Settles like `speak`. Options apply when nothing is
   * queued or still playing; later text joins the speech already under way.
   */
  async queue(text: string, opts: SpeakOptions = {}): Promise<string | undefined> {
    // Speech that already played to the end does not carry its options, such as the message
    // it read, over to this text.
    // SECONDFIRE: local-voice
    if (!this.feed || this.feed.stopped || this.queued === 0 || this.threadId !== opts.threadId) {
      this.queued = 0;
      this.threadId = opts.threadId;
      this.feed?.stop();
      this.feed = this.newFeed(opts);
      this.messageId = opts.messageId;
    }
    const feed = this.feed;
    if (this.snapshot.status === "idle") {
      this.set({ status: "preparing", botId: opts.botId, messageId: this.messageId });
    }
    this.queued += 1;
    try {
      await feed.push(text);
    } catch (error) {
      if (this.feed !== feed) return undefined;
      this.feed = null;
      this.queued = 0;
      const failure = error instanceof PlaybackError ? error.message : errorText(error);
      this.set({ ...IDLE, error: failure });
      // A blocked autoplay shows in the speech state; a toast for it would only repeat it.
      return error instanceof PlaybackError && error.blocked ? undefined : failure;
    }
    // Stopped, or replaced by newer speech, which owns the state now.
    if (this.feed !== feed) return undefined;
    this.queued -= 1;
    if (this.queued === 0) this.set(IDLE);
    return undefined;
  }

  /** The speech under way now reads this message, such as a reply said before it landed. */
  relabel(messageId: string) {
    if (!this.feed) return;
    this.messageId = messageId;
    if (this.snapshot.status !== "idle") this.set({ ...this.snapshot, messageId });
  }

  private newFeed(opts: SpeakOptions): SpeechFeed {
    const spaceId = opts.spaceId === undefined ? selectedSpaceId() : opts.spaceId;
    const voice = opts.deviceVoice;
    // SECONDFIRE: call-answer
    const clips = this.clips(opts, spaceId);
    const lineEnds = this.line?.beforeSpeech();
    return createSpeechFeed<Blob | SpeechSynthesisVoice>({
      prepare: async (text, signal) =>
        voice ? toUtterances(text) : withAbort(clips.prepare(text, signal), signal),
      render: async (utterance, signal) => voice ?? clips.render(utterance, signal),
      play: async (clip, utterance, signal) => {
        await lineEnds; // SECONDFIRE: call-answer
        if (signal.aborted) return;
        this.set({
          status: "speaking",
          botId: opts.botId,
          messageId: this.messageId,
          caption: utterance,
        });
        await this.playClip(clip, utterance, signal); // SECONDFIRE: call-answer
      },
    });
  }

  private async playClip(
    clip: Blob | SpeechSynthesisVoice,
    utterance: string,
    signal: AbortSignal,
  ): Promise<void> {
    const end =
      clip instanceof Blob
        ? await this.play(clip, signal)
        : await speakOnDevice(utterance, clip, signal);
    if (end === "failed" || end === "blocked") throw new PlaybackError(end === "blocked");
  }

  // SECONDFIRE: call-answer
  /** In a call, the computer's own voice says what the server cannot, instead of silence. */
  private clips(opts: SpeakOptions, spaceId: string | null) {
    const prepare = (text: string, signal: AbortSignal) =>
      this.prepare(text, opts, signal, spaceId);
    const render = (utterance: string, signal: AbortSignal) =>
      this.render(utterance, opts, signal, spaceId);
    if (!opts.callId) return { prepare, render };
    const clips = createCallClips(loadCallDeviceVoice);
    return {
      prepare: (text: string, signal: AbortSignal) =>
        prepare(text, signal).catch((error: unknown) => {
          if (signal.aborted) throw error;
          return clips.unprepared(text, error);
        }),
      render: (utterance: string, signal: AbortSignal) =>
        clips.render(utterance, (limit) => render(utterance, limit), signal),
    };
  }

  // SECONDFIRE: call-answer
  /** Says a short text beside the speech state, for the line of a call that waits. */
  async aside(text: string, opts: SpeakOptions, signal: AbortSignal, onAudible: () => void) {
    const spaceId = opts.spaceId === undefined ? selectedSpaceId() : opts.spaceId;
    const clips = this.clips(opts, spaceId);
    const voice = opts.deviceVoice;
    for (const utterance of voice ? [text] : await clips.prepare(text, signal)) {
      const clip = voice ?? (await clips.render(utterance, signal));
      signal.throwIfAborted();
      onAudible();
      await this.playClip(clip, utterance, signal);
    }
  }

  private async prepare(
    text: string,
    opts: SpeakOptions,
    signal: AbortSignal,
    spaceId: string | null,
  ): Promise<string[]> {
    await ensureVoiceConsent(spaceId, opts.scope, signal);
    signal.throwIfAborted();
    const body = await rpc.voice.prepare(
      // SECONDFIRE: local-voice
      {
        text,
        ...(opts.scope && { locale: getActiveUiLocale() }),
        voiceId: opts.voiceId,
        botId: opts.botId,
        scope: opts.scope,
        threadId: opts.threadId,
      },
      { signal, context: { spaceId } },
    );
    if (body.endingSpeech) opts.onEndingSpeech?.(); // SECONDFIRE: local-voice
    if (!body.ready) {
      throw voiceRequestError(voiceNotReadyText(), { status: 409 }, {}); // SECONDFIRE: call-answer
    }
    return body.utterances ?? [];
  }

  private async render(
    text: string,
    opts: SpeakOptions,
    signal: AbortSignal,
    spaceId: string | null,
  ): Promise<Blob> {
    const deadline = requestDeadline(
      VOICE_RESPONSE_TIMEOUT_MS,
      t`Voice request timed out.`,
      signal,
    );
    try {
      const res = await withAbort(
        fetch("/api/voice/speak", {
          method: "POST",
          headers: withSpaceHeaders({ "content-type": "application/json" }, spaceId),
          credentials: "include",
          body: JSON.stringify({
            text,
            // SECONDFIRE: local-voice
            ...(opts.scope && { locale: getActiveUiLocale() }),
            voiceId: opts.voiceId,
            botId: opts.botId,
            scope: opts.scope,
            callId: opts.callId,
            // SECONDFIRE: local-voice
            threadId: opts.threadId,
          }),
          signal: deadline.signal,
        }),
        deadline.signal,
      );
      if (!res.ok) {
        const body = await readVoiceError(res, deadline.signal);
        if (body.code === "AI_CONSENT_REQUIRED") invalidateVoiceConsent();
        throw voiceRequestError(voiceAccountErrorText(body) ?? body.error ?? "", res, body); // SECONDFIRE: call-answer
      }
      // A superseded request must not overwrite the voice of the one that replaced it.
      const served = res.headers.get("x-voice-id");
      if (served && served !== opts.voiceId && !signal.aborted) this.served = served;
      const bytes = await readVoiceAudio(res, deadline.signal);
      return new Blob([new Uint8Array(bytes)], {
        type: res.headers.get("content-type") ?? "audio/mpeg",
      });
    } finally {
      deadline.dispose();
    }
  }

  private play(blob: Blob, signal: AbortSignal): Promise<PlaybackEnd> {
    return new Promise((resolve) => {
      if (signal.aborted) return resolve("stopped");
      this.teardownAudio();
      const url = URL.createObjectURL(blob);
      const audio = this.element();
      audio.src = url;
      this.applySpeechRate();
      this.objectUrl = url;
      let settled = false;
      const done = (end: PlaybackEnd) => {
        if (settled) return;
        settled = true;
        audio.onended = null;
        audio.onerror = null;
        signal.removeEventListener("abort", stopped);
        if (this.settlePlayback === done) this.settlePlayback = null;
        this.teardownAudio();
        resolve(end);
      };
      const stopped = () => done("stopped");
      signal.addEventListener("abort", stopped);
      this.settlePlayback = done;
      audio.onended = () => done("ended");
      audio.onerror = () => done("failed");
      audio
        .play()
        .catch((error: unknown) =>
          done(
            (error as { name?: unknown } | null)?.name === "NotAllowedError" ? "blocked" : "failed",
          ),
        );
    });
  }
}

export const speaker = new Speaker();
