import { randomBytes, randomUUID } from "node:crypto";
import type {
  AdapterContext,
  PhoneAgentSession,
  RealtimeVoiceSession,
  RealtimeVoiceSessionRequest,
} from "@secondfire/adapter-kit";
import { deadlineSignal } from "@secondfire/core";
import { getLogger } from "@secondfire/logging";
import type { RealtimeSocketHandle } from "../../../voice/realtime-ws.js";
import { openRealtimeSocket } from "../../../voice/realtime-ws.js";
import { mulawLoudness } from "../../../voice/secondfire-mulaw.js";
import { saysAll, spokenWords } from "../../../voice/secondfire-phone-agent.js";
import { lineChange } from "../../../voice/secondfire-phone-handover.js";
import { conversationUrl, ElevenAgentError, knownErrorCode } from "./secondfire-agent-api.js";
import {
  ELEVEN_NOBODY_LISTENS,
  elevenIntroduced,
  elevenPhoneInstructions,
} from "./secondfire-phone.prompt.js";
import { PHONE_FORMAT, phoneAddress } from "./secondfire-phone-agent.js";

const BYTES_PER_MS = 8;
/** Loud enough to be a voice on the line, only used to tell when words began. */
const VOICE_LEVEL = 400;
const WORD_GAP_MS = 700;
/** Audio is made faster than it plays, so a pause this long means the reply is all here. */
const REPLY_GAP_MS = 1_200;
/** A turn the service never answers must not hold back the owner's messages. */
const ANSWER_MS = 8_000;
const LAST_WORDS_MS = 1_500;
/** Words said over the introduction may only be written down once it is over. */
const LAST_WORDS_OVER_INTRODUCTION_MS = 4_000;
const INTRODUCTION_TRIES = 3;
/** An introduction whose sound stops for this long before it was declared complete is broken. */
const STALLED_MS = 4_000;
/** Nobody speaks faster than this. A shorter introduction is not whole, whatever is declared. */
const SHORTEST_LETTER_MS = 20;
/** Whoever only greets after this many introductions in a row does not hear them. */
const GREETINGS_IN_A_ROW = 3;
/** After these somebody else may be on the line. */
const HOLDS = new Set(["wait_on_hold", "person_answered"]);
const CHANGES_LISTENER = new Set([...HOLDS, "press_keys"]);
/** What may be done while nobody on the line has heard the introduction. None of it is heard. */
const UNHEARD_TOOLS = new Set([...CHANGES_LISTENER, "ask_user", "end_call", "stop_callbacks"]);
/** How long the service has to answer by itself what was said over the introduction. */
const OWN_ANSWER_MS = 1_500;
/** What shows that the service took up what was said. The end of a reply alone does not. */
const ANSWERS = new Set(["audio", "agent_response", "client_tool_call"]);
/** Sound from the other person kept while the conversation opens again. */
const BACKLOG_FRAMES = 1_000;
/** Of that, what was said to a conversation that was given up before it wrote it down. */
const UNHEARD_FRAMES = 500;
const TRAILING_SILENCE = Buffer.alloc(BYTES_PER_MS * 1_000, 0xff).toString("base64");

interface PhoneEvent {
  type?: string;
  conversation_initiation_metadata_event?: {
    user_input_audio_format?: string;
    agent_output_audio_format?: string;
  };
  ping_event?: { event_id?: number };
  interruption_event?: { event_id?: number };
  audio_event?: {
    event_id?: number;
    audio_base_64?: string;
    is_final?: boolean;
    alignment?: { chars?: string[] };
  };
  user_transcription_event?: { user_transcript?: string; event_id?: number };
  agent_response_event?: { agent_response?: string; event_id?: number };
  agent_response_complete_event?: { event_id?: number };
  agent_response_correction_event?: { corrected_agent_response?: string };
  client_tool_call?: {
    tool_name?: string;
    tool_call_id?: string;
    parameters?: Record<string, unknown>;
  };
  agent_tool_response?: { tool_name?: string };
  error_event?: { code?: unknown };
}

type Reply = { id: string; text: string; heard: boolean; final: boolean; muted: boolean };

/** The introduction, from its first word until the line has played all of it. */
type Introduction = {
  tries: number;
  itemId: string;
  eventId?: number;
  bytes: number;
  /** The letters the service says are in that sound, when it says so. */
  letters: string;
  /** The service ended this turn without having marked its last sound. */
  ended?: boolean;
  /** The service declared its sound complete, and all of it was handed over. */
  sent?: "marked" | "ended";
  /** Its words, when the service has given them. */
  text?: string;
  /** What the service sent after it. Nobody hears it or acts on it before the introduction. */
  later: PhoneEvent[];
  /** What the other person said to this conversation, and to earlier ones. */
  said: string[];
  missed: string[];
};

const newIntroduction = (missed: string[] = [], tries = 1): Introduction => ({
  tries,
  itemId: randomUUID(),
  bytes: 0,
  letters: "",
  later: [],
  said: [],
  missed: [...missed],
});

/**
 * Turns ElevenLabs' conversation into the events every phone engine sends. ElevenLabs decides
 * when to speak: this session holds back what the call must not hear and hands over the owner's
 * messages only between turns. Nothing passes before whoever listens has heard the introduction,
 * except their own words and their request never to be called again.
 */
class ElevenPhoneSession implements RealtimeVoiceSession {
  readonly quietDuringTools = true;
  private handle?: RealtimeSocketHandle;
  private reply?: Reply;
  private replyTimer?: ReturnType<typeof setTimeout>;
  /** Audio up to this event was cut off by the caller. */
  private cut = -1;
  private playingUntil = 0;
  private lastTurn = -1;
  private heardBytes = 0;
  private lastVoice = Number.NEGATIVE_INFINITY;
  /** The last voice that has already become words. */
  private writtenTo = Number.NEGATIVE_INFINITY;
  private speech?: { id: string; startMs?: number; told: boolean };
  /** The next reply answers something that needed no answer. */
  private hush = false;
  /** Tools waiting for their result, by name, and every tool ever asked for. */
  private readonly tools = new Map<string, string>();
  private readonly asked = new Set<string>();
  private answerWanted = false;
  private readonly messages: string[] = [];
  /** The message handed over last, until something was heard or done because of it. */
  private unmet?: string;
  private answerBy = 0;
  private messageTimer?: ReturnType<typeof setTimeout>;
  private recapTimer?: ReturnType<typeof setTimeout>;
  private lastWords?: () => void;
  private readonly opening: PhoneAgentSession["opening"];
  /** Whoever listens now has heard the introduction, or none is needed. */
  private told: boolean;
  /** Nobody listens until the call says that someone answered. */
  private onHold: boolean;
  private introduction?: Introduction;
  /** The introduction this listener heard, whose words can still arrive. */
  private introducedId?: number;
  /** How much had been heard of the other side when the introduction was over. */
  private introducedAt = Number.NEGATIVE_INFINITY;
  /** Whoever listened is fetching somebody. The next one to speak has heard nothing. */
  private left = false;
  /** Whoever listens now has said something, and has given these names. */
  private spoke: boolean;
  private readonly names = new Set<string>();
  private greetings = 0;
  /** What they said last, until they heard an answer. */
  private lastSaid?: string;
  private stalled?: ReturnType<typeof setTimeout>;
  /** Set while the conversation opens again. */
  private backlog?: string[];
  /** Sound over the introduction, from the first voice, that has not become words yet. */
  private unheard: string[] = [];
  private closed = false;
  failure?: string;

  constructor(
    private readonly request: RealtimeVoiceSessionRequest,
    { opening }: PhoneAgentSession,
    private readonly mark: string,
    /** Opens the conversation, with the introduction as its first words or without any. */
    private readonly dial: (introducing: boolean) => Promise<unknown>,
  ) {
    this.opening = opening;
    this.told = !opening || opening.listener === "told";
    this.onHold = opening?.listener === "held";
    this.left = opening?.listener === "left";
    this.spoke = opening?.listener === "told";
    if (opening?.listener === "new") this.introduction = newIntroduction(opening.heard);
  }

  async start() {
    await this.dial(!!this.introduction);
    this.stallAfter();
  }

  /** From here on only this socket's events count. */
  use(handle: RealtimeSocketHandle) {
    this.handle = handle;
  }

  uses(handle: RealtimeSocketHandle) {
    return this.handle === handle;
  }

  receive(event: PhoneEvent) {
    if (this.failure) return;
    if (this.introduction && this.introducing(this.introduction, event)) return;
    if (!this.told && !this.introduction && this.unheardOf(event)) return;
    switch (event.type) {
      case "interruption": {
        const id = event.interruption_event?.event_id;
        if (typeof id === "number") this.cut = Math.max(this.cut, id);
        this.drop();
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
        // Words of the introduction that arrive once it was heard belong to no reply.
        if (id === undefined ? this.opening && this.complete(text) : id === this.introducedId)
          return;
        clearTimeout(this.recapTimer);
        const reply = this.current();
        reply.text = `${reply.text} ${text.trim()}`.trim();
        if (reply.final) this.settle();
        else this.watch();
        return;
      }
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
      case "agent_tool_response":
        if (event.agent_tool_response?.tool_name !== "skip_turn") return;
        clearTimeout(this.recapTimer);
        return this.request.onEvent({ type: "turn_skipped" });
      case "client_error":
        getLogger().warn("ElevenLabs reported a call error", {
          code: knownErrorCode(event.error_event?.code),
        });
    }
  }

  /** True when nobody who heard the introduction is there for what the event would say or do. */
  private unheardOf(event: PhoneEvent): boolean {
    switch (event.type) {
      case "audio":
        // What it says of the keys it pressed, on hold or to somebody who left, is for nobody.
        if (!this.onHold && !this.left && !this.listenerMayChange() && !this.current().muted)
          this.introduce();
        return true;
      case "agent_response":
      case "agent_response_correction":
        return true;
      case "client_tool_call": {
        const { tool_name: name = "", tool_call_id: id } = event.client_tool_call ?? {};
        if (UNHEARD_TOOLS.has(name)) return false;
        this.handle?.send({
          type: "client_tool_result",
          tool_call_id: id,
          result: ELEVEN_NOBODY_LISTENS,
          is_error: true,
        });
        return true;
      }
      default:
        return false;
    }
  }

  private listenerMayChange() {
    return [...this.tools.values()].some((name) => CHANGES_LISTENER.has(name));
  }

  /** True when the introduction took the event, so nothing else may happen because of it. */
  private introducing(introduction: Introduction, event: PhoneEvent): boolean {
    switch (event.type) {
      case "client_error":
        return false;
      case "user_transcript":
        this.heard(event.user_transcription_event);
        return true;
      case "client_tool_call":
        if (event.client_tool_call?.tool_name === "stop_callbacks") return false;
        introduction.later.push(event);
        return true;
      case "interruption":
      case "agent_response_correction": {
        if (!introduction.sent) {
          const heard = event.agent_response_correction_event?.corrected_agent_response;
          if (typeof heard !== "string" || !this.complete(heard)) this.introduceAgain();
          return true;
        }
        // The line still plays the whole introduction. Only a reply nobody has heard is over.
        const id = event.interruption_event?.event_id;
        if (typeof id === "number" && id !== introduction.eventId)
          this.cut = Math.max(this.cut, id);
        introduction.later = introduction.later.filter(({ type }) => type === "client_tool_call");
        return true;
      }
      case "audio": {
        const { event_id: id, audio_base_64: payload } = event.audio_event ?? {};
        if (!introduction.sent) this.introductionSound(introduction, event.audio_event);
        else if (typeof id !== "number" || id !== introduction.eventId)
          introduction.later.push(event);
        // Nothing follows a sound marked as the last. After the end of a turn it was not whole.
        else if (payload && introduction.sent === "ended") this.introduceAgain();
        return true;
      }
      case "agent_response_complete": {
        const id = event.agent_response_complete_event?.event_id;
        if (introduction.sent) introduction.later.push(event);
        else if (introduction.bytes && typeof id === "number" && id === introduction.eventId) {
          introduction.ended = true;
          this.endSoon();
        }
        return true;
      }
      case "agent_response": {
        const { agent_response: text, event_id: id } = event.agent_response_event ?? {};
        if (typeof text !== "string" || !text.trim()) return true;
        introduction.eventId ??= id;
        const own =
          id === undefined
            ? !introduction.sent || this.complete(text)
            : id === introduction.eventId;
        if (!own) introduction.later.push(event);
        // The service said something else in its place.
        else if (!this.complete(text)) this.introduceAgain();
        else introduction.text = text.trim();
        return true;
      }
      default:
        if (introduction.sent) introduction.later.push(event);
        return true;
    }
  }

  private complete(text: string) {
    return saysAll(text, this.opening?.required ?? []);
  }

  /** Only the service can say that the sound of this turn is complete. A pause proves nothing. */
  private introductionSound(introduction: Introduction, audio: PhoneEvent["audio_event"]) {
    introduction.eventId ??= audio?.event_id;
    if (audio?.event_id !== introduction.eventId) return this.introduceAgain();
    const { itemId } = introduction;
    const payload = audio?.audio_base_64;
    if (payload) {
      introduction.bytes += Buffer.byteLength(payload, "base64");
      this.request.onEvent({ type: "audio", payload, itemId });
    }
    introduction.letters += audio?.alignment?.chars?.join("") ?? "";
    if (audio?.is_final) this.introductionSent(introduction, "marked");
    else if (introduction.ended) this.endSoon();
    else this.stallAfter();
  }

  /** Without a mark on its last sound the end of the turn counts, once no more of it is coming. */
  private endSoon() {
    clearTimeout(this.stalled);
    this.stalled = setTimeout(() => {
      const { introduction, opening } = this;
      if (!introduction || introduction.sent) return;
      const { bytes, letters } = introduction;
      const whole =
        bytes / BYTES_PER_MS >= opening!.text.length * SHORTEST_LETTER_MS &&
        (!letters || this.complete(letters));
      if (whole) this.introductionSent(introduction, "ended");
      else this.introduceAgain();
    }, REPLY_GAP_MS);
  }

  private introductionSent(introduction: Introduction, how: NonNullable<Introduction["sent"]>) {
    clearTimeout(this.stalled);
    introduction.sent = how;
    const { itemId, bytes } = introduction;
    this.request.onEvent({ type: "introduction", sound: { itemId, bytes } });
  }

  private stallAfter() {
    clearTimeout(this.stalled);
    if (this.introduction && !this.introduction.sent)
      this.stalled = setTimeout(() => this.introduceAgain(), STALLED_MS);
  }

  /** Whoever listens now has not heard it, or not all of it. */
  introduce() {
    if (this.closed || !this.opening) return;
    if (!this.introduction) {
      this.told = this.onHold = this.left = false;
      this.introduction = newIntroduction(this.lastSaid ? [this.lastSaid] : [], 0);
      this.request.onEvent({ type: "introduction" });
    }
    this.introduceAgain();
  }

  /** It is said in a new conversation, because only the first words of one are said as written. */
  private introduceAgain() {
    const { tries, missed, said } = this.introduction!;
    this.drop();
    if (this.unmet) this.messages.unshift(this.unmet);
    this.unmet = undefined;
    clearTimeout(this.stalled);
    clearTimeout(this.recapTimer);
    if (tries >= INTRODUCTION_TRIES) return this.fail("The introduction could not be completed.");
    this.introduction = newIntroduction([...missed, ...said], tries + 1);
    this.introducedId = undefined;
    this.tools.clear();
    this.answerWanted = this.hush = false;
    this.cut = this.lastTurn = -1;
    this.playingUntil = 0;
    this.backlog = [...this.unheard];
    this.request.onEvent({ type: "speech_started", itemId: randomUUID() });
    const old = this.handle;
    this.handle = undefined;
    void old?.close();
    this.dial(true).then(
      () => {
        if (this.closed) return void this.handle?.close();
        for (const payload of this.backlog ?? []) this.handle?.send({ user_audio_chunk: payload });
        this.backlog = undefined;
        this.stallAfter();
      },
      () => this.fail("The voice could not be reached again."),
    );
  }

  private fail(error: string) {
    if (this.closed) return;
    this.failure = error;
    const { handle } = this;
    if (handle) return void handle.close();
    this.end();
    this.request.onEvent({ type: "closed", error });
  }

  introduced() {
    const introduction = this.introduction;
    if (!introduction?.sent) return;
    this.introduction = undefined;
    this.told = true;
    this.introducedAt = this.heardBytes / BYTES_PER_MS;
    this.introducedId = introduction.eventId;
    this.unheard = [];
    this.playingUntil = 0;
    this.answerBy = Date.now() + ANSWER_MS;
    const { later, missed, said, text } = introduction;
    // The owner's messages come after the question and after what was said meanwhile.
    const waiting = this.messages.splice(0);
    for (const event of later) this.receive(event);
    this.messages.push(...waiting);
    const answered = later.some(({ type }) => type && ANSWERS.has(type));
    if (this.told && (missed.length || !answered)) {
      this.answerBy = Date.now() + ANSWER_MS;
      const words = [...missed, ...said];
      // The service may still answer by itself what was said over the introduction.
      if (missed.length || !said.length) this.recap(words);
      else this.recapTimer = setTimeout(() => this.recap(words), OWN_ANSWER_MS);
    }
    this.deliver();
    return text;
  }

  /**
   * Whether somebody else is on the line, by a fixed rule on what was said. The model is not asked:
   * whoever comes to the phone must hear the introduction even when it does not notice them.
   */
  private changeOf(text: string): "left" | "arrived" | undefined {
    if (!this.opening || this.onHold) return undefined;
    const change = lineChange(text);
    if (this.left) return change?.kind === "leaving" ? undefined : "arrived";
    if (change?.kind === "leaving") return "left";
    const { spoke } = this;
    this.spoke = true;
    const name = change?.kind === "arrived" ? change.name : undefined;
    const known = !!name && this.names.has(name);
    if (name) this.names.add(name);
    // Words said over the introduction may only be written down once it is over.
    const over = this.lastVoice > this.writtenTo && this.lastVoice < this.introducedAt;
    if (this.introduction || !this.told || over || known) return undefined;
    if (change?.kind !== "arrived" && !(change && spoke)) {
      this.greetings = 0;
      return undefined;
    }
    this.spoke = false;
    this.greetings++;
    return "arrived";
  }

  /** Nothing more is said to whoever is leaving, or to a line that nobody holds. */
  private leave() {
    const later = this.introduction?.later ?? [];
    this.introduction = undefined;
    clearTimeout(this.stalled);
    this.playingUntil = 0;
    this.told = false;
    this.left = true;
    this.names.clear();
    this.greetings = 0;
    this.request.onEvent({ type: "listener_left" });
    for (const event of later) this.receive(event);
  }

  private recap(said: string[]) {
    this.messages.unshift(elevenIntroduced(said, this.opening!.question));
    this.answerBy = 0;
    this.deliver();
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
    // Sound of the introduction that comes after its end belongs to no reply.
    if (typeof audio?.event_id === "number" && audio.event_id === this.introducedId) return;
    clearTimeout(this.recapTimer);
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
    if (!reply?.heard || !reply.text) return;
    this.lastSaid = this.unmet = undefined;
    this.request.onEvent({
      type: "transcript",
      speaker: "agent",
      text: reply.text,
      itemId: reply.id,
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
    if (text.startsWith(this.mark) || !spokenWords(text).length) return;
    if (typeof line?.event_id === "number") {
      if (line.event_id <= this.lastTurn) return;
      this.lastTurn = line.event_id;
    }
    clearTimeout(this.recapTimer);
    this.lastSaid = text;
    this.unheard = [];
    const change = this.changeOf(text);
    this.introduction?.said.push(text);
    if (change || (!this.introduction && Date.now() >= this.playingUntil)) {
      // A short "yes" over a reply leaves it playing, so it must not clear the line either.
      this.settle();
      if (change || !this.speech?.told) this.tellSpeech();
    }
    this.hush = false;
    this.answerBy = Date.now() + ANSWER_MS;
    const itemId = this.speech?.id;
    this.speech = undefined;
    this.writtenTo = this.lastVoice;
    this.request.onEvent({ type: "transcript", speaker: "party", text, itemId });
    this.lastWords?.();
    if (change === "left") this.leave();
    else if (change && this.greetings > GREETINGS_IN_A_ROW)
      this.fail("The other side does not hear the introduction.");
    else if (change) this.introduce();
  }

  private toolCall(call: PhoneEvent["client_tool_call"]) {
    const { tool_name: name, tool_call_id: callId, parameters } = call ?? {};
    if (typeof name !== "string" || typeof callId !== "string") return;
    // A repeated call gets no second result, so it must not count as one that is waited for.
    if (this.asked.has(callId)) return;
    this.asked.add(callId);
    clearTimeout(this.recapTimer);
    if (this.introduction) this.hush = false;
    else if (this.reply?.text || this.reply?.muted) this.settle();
    this.tools.set(callId, name);
    if (name !== "person_answered") this.unmet = undefined;
    if (this.opening && CHANGES_LISTENER.has(name)) {
      this.told = false;
      this.onHold ||= HOLDS.has(name);
      if (name !== "person_answered") this.lastSaid = undefined;
    }
    this.request.onEvent({
      type: "tool_call",
      callId,
      name,
      arguments: JSON.stringify(parameters ?? {}),
    });
  }

  /** The owner's messages would talk over a reply, or be lost under a pending tool. */
  private deliver() {
    clearTimeout(this.messageTimer);
    if (this.closed || this.introduction || this.left) return;
    if (!this.messages.length || this.tools.size) return;
    const wait = Math.max(this.answerBy, this.playingUntil) - Date.now();
    if (wait > 0) {
      this.messageTimer = setTimeout(() => this.deliver(), wait);
      return;
    }
    this.hush = false;
    this.answerBy = Date.now() + ANSWER_MS;
    this.unmet = this.messages.shift();
    this.handle?.send({ type: "user_message", text: `${this.mark} ${this.unmet}` });
    this.deliver();
  }

  appendAudio(payload: string, replay?: boolean) {
    if (this.backlog) {
      if (this.backlog.length >= BACKLOG_FRAMES) return false;
      this.backlog.push(payload);
    } else if (!this.handle?.send({ user_audio_chunk: payload }, { dropIfBackedUp: !replay }))
      return false;
    const frame = Buffer.from(payload, "base64");
    const voiced = mulawLoudness(frame) >= VOICE_LEVEL;
    if (!this.told && (voiced || this.unheard.length)) {
      this.unheard.push(payload);
      if (this.unheard.length > UNHEARD_FRAMES) this.unheard.shift();
    }
    if (voiced) {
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
    const spoke =
      this.lastVoice > this.writtenTo &&
      this.heardBytes / BYTES_PER_MS - this.lastVoice < LAST_WORDS_MS;
    if (!this.speech && !spoke) return;
    // There is no request to end the turn. Silence ends it as it does on a live line.
    if (!this.handle?.send({ user_audio_chunk: TRAILING_SILENCE })) return;
    const wait = this.introduction ? LAST_WORDS_OVER_INTRODUCTION_MS : LAST_WORDS_MS;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, wait);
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
    // A conversation that was opened again does not know what the one before it asked for.
    if (!this.tools.delete(callId)) return;
    this.handle?.send({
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
    if (this.closed) return;
    this.closed = true;
    // Only a line that was all sent can still be reported.
    if (!this.introduction) this.settle();
    this.drop();
    this.lastWords?.();
    clearTimeout(this.messageTimer);
    clearTimeout(this.recapTimer);
    clearTimeout(this.stalled);
  }

  async close() {
    this.end();
    await this.handle?.close();
  }
}

export async function openElevenPhone(
  request: RealtimeVoiceSessionRequest,
  context: AdapterContext,
  connect: typeof openRealtimeSocket<RealtimeVoiceSession> = openRealtimeSocket,
): Promise<RealtimeVoiceSession> {
  const agent = request.phoneAgent;
  if (!agent) throw new Error("An ElevenLabs phone call needs its agent");
  const mark = `[system ${randomBytes(9).toString("base64url")}]`;
  let { address } = agent;
  const ask = async () => {
    const signal = deadlineSignal(15_000, request.signal ?? context.signal);
    address = await phoneAddress(request.apiKey, agent.id, signal).catch((error: unknown) => {
      throw error instanceof ElevenAgentError ? error.shown : error;
    });
  };
  /** Resolves once the conversation takes sound. */
  const converse = (introducing: boolean, instructions: string) => {
    let ready = false;
    let own: RealtimeSocketHandle;
    return connect(
      {
        providerName: "ElevenLabs",
        headers: {},
        url: conversationUrl(address?.url, agent.id),
        signal: request.signal,
        onOpen(handle) {
          handle.send({
            type: "conversation_initiation_client_data",
            conversation_config_override: {
              agent: {
                first_message: introducing ? agent.opening!.text : "",
                prompt: { prompt: elevenPhoneInstructions(instructions, agent, mark) },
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
          if (!event || !session.uses(handle)) return;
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
          if (!session.uses(own)) return;
          session.end();
          const error = session.failure ?? (intentional ? undefined : "ElevenLabs ended the call.");
          request.onEvent({ type: "closed", ...(error && { error }) });
        },
      },
      context,
      (handle) => {
        own = handle;
        session.use(handle);
        return session;
      },
    );
  };
  let opened = false;
  const dial = async (introducing: boolean) => {
    const again = opened ? await agent.instructions?.() : undefined;
    const instructions = again ?? request.instructions;
    opened = true;
    const kept = !!address && address.expiresAt > Date.now();
    if (!kept) await ask();
    await converse(introducing, instructions).catch(async (error: unknown) => {
      // An address asked for before the phone rang may have been withdrawn since.
      if (!kept || request.signal?.aborted || context.signal.aborted) throw error;
      await ask();
      await converse(introducing, instructions);
    });
  };
  const session = new ElevenPhoneSession(request, agent, mark, dial);
  await session.start();
  return session;
}
