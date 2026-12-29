import { randomBytes, randomUUID } from "node:crypto";
import type {
  AdapterContext,
  RealtimeVoiceSession,
  RealtimeVoiceSessionRequest,
} from "@secondfire/adapter-kit";
import { deadlineSignal } from "@secondfire/core";
import { getLogger } from "@secondfire/logging";
import type { RealtimeSocketHandle } from "../../../voice/realtime-ws.js";
import { openRealtimeSocket } from "../../../voice/realtime-ws.js";
import { mulawLoudness } from "../../../voice/secondfire-mulaw.js";
import {
  conversationUrl,
  ElevenAgentError,
  elevenAgentRequest,
  signedUrlPath,
} from "./secondfire-agent-api.js";
import { elevenNoticeCutOff, elevenPhoneInstructions } from "./secondfire-phone.prompt.js";
import { flattenedTools, PHONE_FORMAT } from "./secondfire-phone-agent.js";

const BYTES_PER_MS = 8;
/** Loud enough to be a voice on the line, only used to tell when words began. */
const VOICE_LEVEL = 400;
const WORD_GAP_MS = 700;
/** Audio is made faster than it plays, so a pause this long means the reply is all here. */
const REPLY_GAP_MS = 1_200;
/** A turn the service never answers must not hold back the owner's messages. */
const ANSWER_MS = 8_000;
const LAST_WORDS_MS = 1_500;
const TRAILING_SILENCE = Buffer.alloc(BYTES_PER_MS * 1_000, 0xff).toString("base64");

interface PhoneEvent {
  type?: string;
  conversation_initiation_metadata_event?: {
    user_input_audio_format?: string;
    agent_output_audio_format?: string;
  };
  ping_event?: { event_id?: number };
  interruption_event?: { event_id?: number };
  audio_event?: { event_id?: number; audio_base_64?: string; is_final?: boolean };
  user_transcription_event?: { user_transcript?: string; event_id?: number };
  agent_response_event?: { agent_response?: string; event_id?: number };
  agent_response_complete_event?: { event_id?: number };
  agent_response_correction_event?: { corrected_agent_response?: string };
  client_tool_call?: {
    tool_name?: string;
    tool_call_id?: string;
    parameters?: Record<string, unknown>;
  };
  error_event?: { code?: number };
}

type Reply = { id: string; text: string; heard: boolean; final: boolean; muted: boolean };
type PhoneAgent = NonNullable<RealtimeVoiceSessionRequest["phoneAgent"]>;

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * Turns one ElevenLabs conversation into the events every phone engine sends. ElevenLabs decides
 * when to speak: this session holds back what the call must not hear and hands over the owner's
 * messages only between turns.
 */
class ElevenPhoneSession implements RealtimeVoiceSession {
  readonly quietDuringTools = true;
  private readonly flattened: Set<string>;
  private reply?: Reply;
  private replyTimer?: ReturnType<typeof setTimeout>;
  /** Audio up to this event was cut off by the caller. */
  private cut = -1;
  private playingUntil = 0;
  private lastTurn = -1;
  private heardBytes = 0;
  private lastVoice = Number.NEGATIVE_INFINITY;
  private speech?: { id: string; startMs?: number; told: boolean };
  /** The next reply answers something that needed no answer. */
  private hush = false;
  private readonly tools = new Set<string>();
  private answerWanted = false;
  private readonly messages: string[] = [];
  private answerBy = 0;
  private messageTimer?: ReturnType<typeof setTimeout>;
  private lastWords?: () => void;
  /** The part of the introduction that must be heard, until it was. */
  private notice?: string;
  private noticeCut = false;
  private closed = false;

  constructor(
    private readonly handle: RealtimeSocketHandle,
    private readonly request: RealtimeVoiceSessionRequest,
    agent: PhoneAgent,
    private readonly mark: string,
  ) {
    this.flattened = flattenedTools(request.tools);
    this.notice = agent.opening?.notice;
    if (agent.opening) this.answerBy = Date.now() + ANSWER_MS;
  }

  receive(event: PhoneEvent) {
    switch (event.type) {
      case "interruption": {
        const id = event.interruption_event?.event_id;
        if (typeof id === "number") this.cut = Math.max(this.cut, id);
        this.drop();
        this.noticeCut = !!this.notice;
        this.playingUntil = 0;
        // Their words are on the way and will get a reply of their own.
        this.answerBy = Date.now() + ANSWER_MS;
        this.tellSpeech();
        return;
      }
      case "audio":
        return this.audio(event.audio_event);
      case "agent_response": {
        const { agent_response: text, event_id: id } = event.agent_response_event ?? {};
        if (typeof text !== "string" || !text.trim() || this.wasCut(id)) return;
        const reply = this.current();
        reply.text = `${reply.text} ${text.trim()}`.trim();
        if (reply.final) this.settle();
        else this.watch();
        return;
      }
      case "agent_response_correction":
        return this.corrected(event.agent_response_correction_event?.corrected_agent_response);
      case "agent_response_complete":
        if (this.wasCut(event.agent_response_complete_event?.event_id)) return;
        this.settle();
        this.hush = false;
        this.answerBy = 0;
        return this.deliver();
      case "user_transcript":
        return this.heard(event.user_transcription_event);
      case "client_tool_call":
        return this.toolCall(event.client_tool_call);
      case "client_error":
        getLogger().warn("ElevenLabs reported a call error", { code: event.error_event?.code });
    }
  }

  private wasCut(id: number | undefined) {
    return typeof id === "number" && id <= this.cut;
  }

  private current() {
    this.reply ??= { id: randomUUID(), text: "", heard: false, final: false, muted: this.hush };
    return this.reply;
  }

  private drop() {
    clearTimeout(this.replyTimer);
    this.reply = undefined;
  }

  private audio(audio: PhoneEvent["audio_event"]) {
    if (this.wasCut(audio?.event_id)) return;
    const reply = this.current();
    const payload = audio?.audio_base_64;
    if (payload && !reply.muted) {
      reply.heard = true;
      const ms = Buffer.byteLength(payload, "base64") / BYTES_PER_MS;
      this.playingUntil = Math.max(Date.now(), this.playingUntil) + ms;
      this.request.onEvent({ type: "audio", payload, itemId: reply.id });
    }
    if (audio?.is_final) reply.final = true;
    if (reply.final && reply.text) this.settle();
    else this.watch();
  }

  private watch() {
    clearTimeout(this.replyTimer);
    this.replyTimer = setTimeout(() => {
      if (this.reply?.text) this.settle();
    }, REPLY_GAP_MS);
  }

  /** Reports a reply once its words and its audio are both here. */
  private settle() {
    const reply = this.reply;
    this.drop();
    if (reply?.heard && reply.text)
      this.request.onEvent({
        type: "transcript",
        speaker: "agent",
        text: reply.text,
        itemId: reply.id,
      });
  }

  private corrected(spoken: string | undefined) {
    const notice = this.notice;
    this.notice = undefined;
    if (!notice || typeof spoken !== "string") return;
    if (words(spoken).join(" ").includes(words(notice).join(" "))) return;
    this.handle.send({
      type: "contextual_update",
      text: `${this.mark} ${elevenNoticeCutOff(notice)}`,
    });
  }

  private tellSpeech() {
    this.speech ??= { id: randomUUID(), told: false };
    this.speech.told = true;
    this.request.onEvent({
      type: "speech_started",
      itemId: this.speech.id,
      audioStartMs: this.speech.startMs,
    });
  }

  private heard(line: PhoneEvent["user_transcription_event"]) {
    const text = line?.user_transcript?.trim() ?? "";
    // Messages come back as the caller's words, and silence as dots.
    if (text.startsWith(this.mark) || !words(text).length) return;
    if (typeof line?.event_id === "number") {
      if (line.event_id <= this.lastTurn) return;
      this.lastTurn = line.event_id;
    }
    // A short "yes" over a reply leaves it playing, so it must not clear the line either.
    if (Date.now() >= this.playingUntil) {
      this.settle();
      if (!this.noticeCut) this.notice = undefined;
      if (!this.speech?.told) this.tellSpeech();
    }
    this.hush = false;
    this.answerBy = Date.now() + ANSWER_MS;
    const itemId = this.speech?.id;
    this.speech = undefined;
    this.request.onEvent({ type: "transcript", speaker: "party", text, itemId });
    this.lastWords?.();
  }

  private toolCall(call: PhoneEvent["client_tool_call"]) {
    const { tool_name: name, tool_call_id: callId, parameters } = call ?? {};
    if (typeof name !== "string" || typeof callId !== "string") return;
    if (this.reply?.text || this.reply?.muted) this.settle();
    this.tools.add(callId);
    this.request.onEvent({
      type: "tool_call",
      callId,
      name,
      arguments: JSON.stringify({
        ...parameters,
        ...(this.flattened.has(name) && { asText: true }),
      }),
    });
  }

  /** The owner's messages would talk over a reply, or be lost under a pending tool. */
  private deliver() {
    clearTimeout(this.messageTimer);
    if (this.closed || !this.messages.length || this.tools.size) return;
    const wait = Math.max(this.answerBy, this.playingUntil) - Date.now();
    if (wait > 0) {
      this.messageTimer = setTimeout(() => this.deliver(), wait);
      return;
    }
    this.hush = false;
    this.answerBy = Date.now() + ANSWER_MS;
    this.handle.send({ type: "user_message", text: `${this.mark} ${this.messages.shift()}` });
    this.deliver();
  }

  appendAudio(payload: string, replay?: boolean) {
    // What was said while the line opened would interrupt the introduction that answers it.
    if (replay && this.request.phoneAgent?.opening) return false;
    if (!this.handle.send({ user_audio_chunk: payload }, { dropIfBackedUp: !replay })) return false;
    const frame = Buffer.from(payload, "base64");
    if (mulawLoudness(frame) >= VOICE_LEVEL) {
      const at = this.heardBytes / BYTES_PER_MS;
      if (!this.speech && at - this.lastVoice >= WORD_GAP_MS)
        this.speech = { id: randomUUID(), startMs: Math.round(at), told: false };
      this.lastVoice = at;
    } else if (this.speech) {
      // A noise that never became words must not date the next sentence.
      const quiet = this.heardBytes / BYTES_PER_MS - this.lastVoice;
      if (quiet > REPLY_GAP_MS * 2) this.speech = undefined;
    }
    this.heardBytes += frame.length;
    return true;
  }

  async finishInput() {
    const spoke = this.heardBytes / BYTES_PER_MS - this.lastVoice < LAST_WORDS_MS;
    if (!this.speech && !spoke) return;
    // There is no request to end the turn. Silence ends it as it does on a live line.
    if (!this.handle.send({ user_audio_chunk: TRAILING_SILENCE })) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, LAST_WORDS_MS);
      this.lastWords = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  instruct(text: string) {
    this.messages.push(text);
    this.deliver();
  }

  toolResult(callId: string, output: string, respond: boolean) {
    this.tools.delete(callId);
    this.handle.send({
      type: "client_tool_result",
      tool_call_id: callId,
      result: output,
      is_error: false,
    });
    // ElevenLabs speaks once after its tools. The caller hears it only when an answer was wanted.
    this.answerWanted ||= respond;
    this.hush = !this.answerWanted;
    if (!this.tools.size) this.answerWanted = false;
    this.answerBy = Date.now() + ANSWER_MS;
    this.deliver();
  }

  end() {
    this.closed = true;
    this.settle();
    this.lastWords?.();
    clearTimeout(this.messageTimer);
  }

  async close() {
    this.end();
    await this.handle.close();
  }
}

export async function openElevenPhone(
  request: RealtimeVoiceSessionRequest,
  context: AdapterContext,
  connect: typeof openRealtimeSocket<RealtimeVoiceSession> = openRealtimeSocket,
): Promise<RealtimeVoiceSession> {
  const agent = request.phoneAgent;
  if (!agent) throw new Error("An ElevenLabs phone call needs its agent");
  const signed = await elevenAgentRequest<{ signed_url?: unknown }>(
    request.apiKey,
    signedUrlPath(agent.id),
    { step: "sign", signal: deadlineSignal(15_000, request.signal ?? context.signal) },
  ).catch((error: unknown) => {
    throw error instanceof ElevenAgentError ? error.shown : error;
  });
  const mark = `[system ${randomBytes(9).toString("base64url")}]`;
  let session: ElevenPhoneSession;
  let ready = false;
  return connect(
    {
      providerName: "ElevenLabs",
      headers: {},
      url: conversationUrl(signed?.signed_url, agent.id),
      signal: request.signal,
      onOpen(handle) {
        handle.send({
          type: "conversation_initiation_client_data",
          conversation_config_override: {
            agent: {
              first_message: agent.opening?.text ?? "",
              prompt: { prompt: elevenPhoneInstructions(request.instructions, agent, mark) },
            },
          },
        });
      },
      onMessage(raw, handle) {
        let event: PhoneEvent | null;
        try {
          event = JSON.parse(raw);
        } catch {
          return;
        }
        if (!event) return;
        if (event.type === "ping") {
          handle.send({ type: "pong", event_id: event.ping_event?.event_id });
        } else if (ready) {
          session.receive(event);
        } else if (event.type === "conversation_initiation_metadata") {
          const formats = event.conversation_initiation_metadata_event;
          if (
            formats?.user_input_audio_format !== PHONE_FORMAT ||
            formats.agent_output_audio_format !== PHONE_FORMAT
          )
            return handle.failBeforeOpen("Unexpected voice audio format.");
          ready = true;
          handle.markOpened();
        }
      },
      onClose(intentional) {
        session.end();
        request.onEvent({
          type: "closed",
          ...(!intentional && { error: "ElevenLabs ended the call." }),
        });
      },
    },
    context,
    (handle) => {
      session = new ElevenPhoneSession(handle, request, agent, mark);
      return session;
    },
  );
}
