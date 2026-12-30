import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { RealtimeVoiceSession } from "@secondfire/adapter-kit";
import { abortableDelay } from "@secondfire/core";
import { vi } from "vitest";
import type { WebSocket } from "ws";
import { WebSocketServer } from "ws";
import { openRealtimeSocket } from "../../../voice/realtime-ws.js";
import { mulawLoudness } from "../../../voice/secondfire-mulaw.js";
import type { phoneAgentConfig } from "./secondfire-phone-agent.js";

export const FAKE_KEY = "only-for-fake-elevenlabs";
const BYTES_PER_MS = 8;
const VOICE_LEVEL = 400;
const CHUNK_MS = 200;

type AgentConfig = ReturnType<typeof phoneAgentConfig>;
type Frame = Record<string, unknown> & { type?: string };
/** What the stand-in's model does with what it heard. A tool can be sent `twice`, by mistake. */
export type Step =
  | { say: string }
  | { tool: string; args?: Record<string, unknown>; twice?: boolean };

/** One mu-law sound, loud enough to count as a voice. */
export function voiceSound(ms: number) {
  return Buffer.from(
    Array.from({ length: ms * BYTES_PER_MS }, (_, i) => (i % 8 < 4 ? 0x10 : 0x90)),
  );
}

/** Twice as fast as people speak, to keep the tests short. */
const LETTER_MS = 20;
export const speechMs = (text: string) => Math.max(400, text.length * LETTER_MS);

const LETTER = [1, 2, 3];
/** The sound of a sentence. Each letter is in its own stretch of it, for `lettersIn` to read. */
function sentenceSound(text: string) {
  const sound = voiceSound(speechMs(text));
  for (const [index, letter] of [...text].entries())
    sound.set(
      [...LETTER, letter.charCodeAt(0) >> 8, letter.charCodeAt(0) & 255],
      index * LETTER_MS * BYTES_PER_MS,
    );
  return sound;
}

/** The letters that begin in a stretch of sound: what someone listening to it has heard. */
export function lettersIn(sound: Buffer) {
  let text = "";
  const mark = Buffer.from(LETTER);
  for (let at = sound.indexOf(mark); at >= 0; at = sound.indexOf(mark, at + 1))
    if (at + 5 <= sound.length) text += String.fromCharCode(sound.readUInt16BE(at + 3));
  return text;
}

/** Times a real account would add. Invented, so tests can subtract them. */
const DELAYS = { rest: 0, open: 0, transcript: 60, think: 80 };

/** What can go wrong while the first message is said. */
export type Fault =
  /** Cut off, as by a service that ignored our setting. */
  | { cut: number; correction?: boolean }
  /** Its sound stops here. The service goes on as if nothing had happened. */
  | { stops: number }
  /** All of its sound comes, but neither its last part nor the end of the turn is declared. */
  | "undeclared"
  /** All of its sound comes and the turn ends, but its last part is not marked. */
  | "unmarked"
  /** The rest of its sound belongs to another turn. */
  | { otherTurn: number }
  /** The service says something else in its place. */
  | { says: string };

/**
 * A stand-in for ElevenLabs' agent API and conversation socket, in the documented message format.
 * It hears loudness only: the words come from `spoken`, in order.
 */
export class FakeElevenLabs {
  readonly agents = new Map<string, AgentConfig>();
  readonly requests: { method: string; path: string; key?: string | null; body?: AgentConfig }[] =
    [];
  readonly conversations: FakeConversation[] = [];
  /** The words of the next phrases on the line. */
  readonly spoken: string[] = [];
  voices = [
    { voice_id: "voice_first", name: "Prima" },
    { voice_id: "voice_second", name: "Seconda" },
    { voice_id: "voice_third", name: "Terza" },
  ];
  retention: "allowed" | "refused" | "ignored" = "allowed";
  /** The model the account stores instead of the one asked for. */
  forcedModel?: string;
  /** The backup models it stores instead. */
  forcedBackup?: string[];
  /** Status of every signed address, and how often one is refused once it was given. */
  signStatus = 200;
  /** An agent is made, but its id never arrives. */
  losesAnswer = false;
  deleteStatus = 200;
  /** What the account accepts as its key. */
  key: string | null = FAKE_KEY;
  /** What goes wrong with the next first messages, in order. */
  faults: (Fault | undefined)[] = [];
  /**
   * When the words of a reply are sent. The documentation only says that they usually come after
   * its sound has begun, so nothing may depend on having them.
   */
  words: "after_sound" | "with_sound" | "never" = "after_sound";
  delays = { ...DELAYS };
  /** Answers a phrase, a message (`message:`) or a tool's result (`tool:name:`). */
  model: (heard: string) => Step[] = () => [];
  private readonly server = new WebSocketServer({ port: 0, host: "127.0.0.1" });

  private readonly listening = once(this.server, "listening");

  constructor() {
    vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => this.rest(new URL(url), init));
    this.server.on("connection", (socket, request) => {
      const agent = this.agents.get(
        new URL(request.url!, "ws://fake").searchParams.get("agent_id")!,
      );
      if (!agent) return socket.close(3000, "no agent");
      this.conversations.push(new FakeConversation(this, socket, agent));
    });
  }

  /** The adapter's own socket, pointed at this server after it has checked the address. */
  connect: typeof openRealtimeSocket<RealtimeVoiceSession> = async (config, context, create) => {
    await this.listening;
    const url = new URL(config.url);
    url.protocol = "ws:";
    url.host = `127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return openRealtimeSocket({ ...config, url }, context, create);
  };

  get conversation() {
    return this.conversations.at(-1)!;
  }

  private async rest(url: URL, init: RequestInit): Promise<Response> {
    const method = init.method ?? "GET";
    const path = url.pathname.replace("/v1", "");
    const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    const key = new Headers(init.headers).get("xi-api-key");
    this.requests.push({ method, path, key, body });
    if (url.origin !== "https://api.elevenlabs.io") throw new Error("Only ElevenLabs is faked");
    if (key !== this.key)
      return Response.json({ detail: { status: "invalid_api_key" } }, { status: 401 });
    if (this.delays.rest) await abortableDelay(this.delays.rest);
    if (path === "/voices") return Response.json({ voices: this.voices });
    if (path === "/convai/agents/create") {
      if (this.retention === "refused")
        return Response.json(
          {
            detail: {
              code: "feature_not_available",
              param: "platform_settings.privacy.zero_retention_mode",
              message: "Zero retention mode is not available on this plan.",
            },
          },
          { status: 403 },
        );
      const id = `agent_${randomUUID().replaceAll("-", "")}`;
      const stored = structuredClone(body as AgentConfig);
      if (this.retention === "ignored")
        stored.platform_settings.privacy.zero_retention_mode = false;
      const { prompt } = stored.conversation_config.agent;
      if (this.forcedModel) prompt.llm = this.forcedModel;
      if (this.forcedBackup) prompt.backup_llm_config.order = this.forcedBackup;
      this.agents.set(id, stored);
      if (this.losesAnswer) throw new TypeError("fetch failed");
      return Response.json({ agent_id: id });
    }
    if (path === "/convai/conversation/get-signed-url") {
      const id = url.searchParams.get("agent_id")!;
      if (!this.agents.has(id)) return Response.json({ detail: "not found" }, { status: 404 });
      if (this.signStatus !== 200)
        return Response.json({ detail: "refused" }, { status: this.signStatus });
      const signed_url = `wss://api.elevenlabs.io/v1/convai/conversation?agent_id=${id}&token=fake`;
      return Response.json({ signed_url });
    }
    const id = path.replace("/convai/agents/", "");
    const agent = this.agents.get(id);
    if (!agent) return Response.json({ detail: "not found" }, { status: 404 });
    if (method !== "DELETE") return Response.json({ agent_id: id, ...agent });
    if (this.deleteStatus === 200) this.agents.delete(id);
    return new Response(null, { status: this.deleteStatus });
  }

  async close() {
    for (const client of this.server.clients) client.terminate();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
}

class FakeConversation {
  readonly frames: Frame[] = [];
  /** When each reply's first sound and each interruption left, for measuring what comes after. */
  readonly sentAt: { type: "audio" | "interruption"; at: number }[] = [];
  private event = 0;
  private playingUntil = 0;
  private turn?: AbortController;
  private loudMs = 0;
  private quietMs = 0;
  private readonly tools = new Map<string, string>();
  private readonly again = new Map<string, object>();

  constructor(
    private readonly fake: FakeElevenLabs,
    readonly socket: WebSocket,
    private readonly agent: AgentConfig,
  ) {
    socket.on("message", (data) => this.receive(JSON.parse(String(data))));
  }

  get opening() {
    return this.frames.find(({ type }) => type === "conversation_initiation_client_data") as
      | {
          conversation_config_override: {
            agent: { first_message: string; prompt: { prompt: string } };
          };
        }
      | undefined;
  }

  send(message: object) {
    this.socket.send(JSON.stringify(message));
  }

  private receive(frame: Frame) {
    if (typeof frame.user_audio_chunk === "string")
      return this.hear(Buffer.from(frame.user_audio_chunk, "base64"));
    this.frames.push(frame);
    if (frame.type === "conversation_initiation_client_data")
      setTimeout(() => this.begin(), this.fake.delays.open);
    if (frame.type === "user_message") {
      // The service reports a message as if it had been said.
      this.transcript(String(frame.text));
      void this.answer(`message:${frame.text}`);
    }
    if (frame.type === "client_tool_result") {
      const name = this.tools.get(String(frame.tool_call_id));
      this.tools.delete(String(frame.tool_call_id));
      const again = this.again.get(String(frame.tool_call_id));
      if (again) this.send(again);
      void this.answer(`tool:${name}:${frame.result}`);
    }
  }

  private begin() {
    const { asr, tts } = this.agent.conversation_config;
    this.send({
      type: "conversation_initiation_metadata",
      conversation_initiation_metadata_event: {
        conversation_id: "conv_fake",
        user_input_audio_format: asr.user_input_audio_format,
        agent_output_audio_format: tts.agent_output_audio_format,
      },
    });
    this.send({ type: "ping", ping_event: { event_id: 1 } });
    const say = this.opening?.conversation_config_override.agent.first_message;
    if (say) void this.introduce(say);
  }

  private hear(audio: Buffer) {
    for (let at = 0; at < audio.length; at += 160) {
      const frame = audio.subarray(at, at + 160);
      const ms = frame.length / BYTES_PER_MS;
      if (mulawLoudness(frame) >= VOICE_LEVEL) {
        this.loudMs += ms;
        this.quietMs = 0;
        if (this.loudMs >= 100 && !this.protected && !this.ignored()) this.interrupt();
        continue;
      }
      this.quietMs += ms;
      if (this.quietMs < 200) continue;
      const spoke = this.loudMs >= 100;
      this.loudMs = 0;
      if (spoke) void this.phrase();
    }
  }

  /** The first message still plays and the agent was set not to be interrupted during it. */
  private get protected() {
    return (
      this.introducing &&
      this.agent.conversation_config.agent.disable_first_message_interruptions &&
      performance.now() < this.playingUntil
    );
  }

  /**
   * What is documented: an utterance made only of listed terms, repeated or combined in any case.
   * The default terms of a language are acknowledgements and are published in part, so none of
   * them counts here.
   */
  private ignored() {
    const plain = (text: string) =>
      text
        .toLowerCase()
        .match(/[\p{L}\p{N}]+/gu)
        ?.join(" ") ?? "";
    const terms = (this.agent.conversation_config.turn.interruption_ignore_terms ?? [])
      .map(plain)
      .toSorted((a, b) => b.length - a.length);
    let rest = plain(this.fake.spoken[0] ?? "");
    while (rest) {
      const term = terms.find((listed) => rest === listed || rest.startsWith(`${listed} `));
      if (!term) return false;
      rest = rest.slice(term.length).trimStart();
    }
    return true;
  }

  private introducing = false;
  private fault?: Fault;

  private async introduce(say: string) {
    this.introducing = true;
    const fault = this.fake.faults.shift();
    if (typeof fault === "object" && "cut" in fault)
      setTimeout(() => {
        this.introducing = false;
        this.interrupt(fault.correction);
      }, fault.cut);
    this.fault = fault;
    await this.reply([{ say: typeof fault === "object" && "says" in fault ? fault.says : say }]);
  }

  private async phrase() {
    const words = this.fake.spoken.shift() ?? "...";
    if (this.protected) {
      // The documentation promises these words for the next turn, not a turn of their own.
      if (!this.agent.conversation_config.turn.transcribe_on_disabled_interruptions) return;
      await abortableDelay(this.fake.delays.transcript);
      return this.transcript(words);
    }
    await abortableDelay(this.fake.delays.transcript);
    const over = performance.now() < this.playingUntil;
    this.transcript(words);
    // Said over a reply without stopping it, or no words at all: nothing to answer.
    if (over || words === "...") return;
    await this.answer(words);
  }

  transcript(user_transcript: string) {
    this.send({
      type: "user_transcript",
      user_transcription_event: { user_transcript, event_id: ++this.event },
    });
  }

  private async answer(heard: string) {
    this.introducing = false;
    this.fault = undefined;
    // It does as a message tells it, unless a test says otherwise.
    const asked = /ask only: "(.*)"$/.exec(heard)?.[1];
    const steps = this.fake.model(heard);
    await this.reply(asked && !steps.length ? [{ say: asked }] : steps, this.fake.delays.think);
  }

  /** Audio is made four times faster than it plays, as the service does. */
  private async reply(steps: Step[], think = 0) {
    this.turn?.abort();
    const turn = new AbortController();
    this.turn = turn;
    await abortableDelay(think, turn.signal);
    let waits = false;
    for (const step of steps) {
      if (turn.signal.aborted) return;
      if ("tool" in step) {
        const id = `call_${randomUUID()}`;
        const last = this.agent.conversation_config.agent.prompt.tools.find(
          ({ name }) => name === step.tool,
        );
        if (last?.execution_mode === "post_tool_speech")
          await abortableDelay(this.playingUntil - performance.now(), turn.signal);
        if (turn.signal.aborted) return;
        this.tools.set(id, step.tool);
        waits = true;
        const call = {
          type: "client_tool_call",
          client_tool_call: {
            tool_name: step.tool,
            tool_call_id: id,
            parameters: step.args ?? {},
            event_id: this.event,
            expects_response: true,
          },
        };
        if (step.twice) this.again.set(id, call);
        this.send(call);
      } else await this.speak(step.say, turn.signal);
    }
    if (!waits && !turn.signal.aborted && this.fault !== "undeclared")
      this.send({
        type: "agent_response_complete",
        agent_response_complete_event: { event_id: this.event },
      });
  }

  private speaking?: { text: string; from: number };

  private async speak(text: string, signal: AbortSignal) {
    let event_id = ++this.event;
    const { fault } = this;
    const words = () =>
      this.send({
        type: "agent_response",
        agent_response_event: { agent_response: text, event_id },
      });
    const total = speechMs(text);
    const sound = sentenceSound(text);
    const from = Math.max(performance.now(), this.playingUntil);
    this.speaking = { text, from };
    for (let sent = 0; sent < total; sent += CHUNK_MS) {
      if (signal.aborted) return;
      if (typeof fault === "object" && "stops" in fault && sent >= fault.stops) break;
      if (typeof fault === "object" && "otherTurn" in fault && sent === fault.otherTurn)
        event_id = ++this.event;
      if (!sent) this.sentAt.push({ type: "audio", at: performance.now() });
      const ms = Math.min(CHUNK_MS, total - sent);
      this.playingUntil = Math.max(from + sent + ms, performance.now());
      this.send({
        type: "audio",
        audio_event: {
          audio_base_64: sound
            .subarray(sent * BYTES_PER_MS, (sent + ms) * BYTES_PER_MS)
            .toString("base64"),
          event_id,
          ...(sent + ms >= total && typeof fault !== "string" && { is_final: true }),
        },
      });
      if (!sent && this.fake.words === "with_sound") words();
      await abortableDelay(ms / 4, signal);
    }
    if (this.fake.words === "after_sound" && !signal.aborted) words();
  }

  private interrupt(correction = true) {
    const said = this.speaking;
    if (!said || performance.now() >= this.playingUntil) return;
    this.turn?.abort();
    this.speaking = undefined;
    this.playingUntil = 0;
    this.sentAt.push({ type: "interruption", at: performance.now() });
    this.send({ type: "interruption", interruption_event: { event_id: this.event } });
    if (!correction) return;
    const heard = (performance.now() - said.from) / speechMs(said.text);
    this.send({
      type: "agent_response_correction",
      agent_response_correction_event: {
        original_agent_response: said.text,
        corrected_agent_response: said.text.slice(0, Math.floor(said.text.length * heard)),
      },
    });
  }
}
