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
/** What the stand-in's model does with what it heard. */
export type Step = { say: string } | { tool: string; args?: Record<string, unknown> };

/** One mu-law sound, loud enough to count as a voice. */
export function voiceSound(ms: number) {
  return Buffer.from(
    Array.from({ length: ms * BYTES_PER_MS }, (_, i) => (i % 8 < 4 ? 0x10 : 0x90)),
  );
}

export const speechMs = (text: string) => Math.max(400, text.length * 45);

/** Times a real account would add. Invented, so tests can subtract them. */
const DELAYS = { rest: 0, transcript: 60, think: 80 };

/**
 * A stand-in for ElevenLabs' agent API and conversation socket, in the documented message format.
 * It hears loudness only: the words come from `spoken`, in order.
 */
export class FakeElevenLabs {
  readonly agents = new Map<string, AgentConfig>();
  readonly requests: { method: string; path: string; body?: AgentConfig }[] = [];
  readonly conversations: FakeConversation[] = [];
  /** The words of the next phrases on the line. */
  readonly spoken: string[] = [];
  voices = [
    { voice_id: "voice_first", name: "Prima" },
    { voice_id: "voice_second", name: "Seconda" },
    { voice_id: "voice_third", name: "Terza" },
  ];
  retention: "allowed" | "refused" | "ignored" = "allowed";
  /** A new agent is not in the account's list yet. */
  listLags = false;
  deleteStatus = 200;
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
    this.requests.push({ method, path, body });
    if (url.origin !== "https://api.elevenlabs.io") throw new Error("Only ElevenLabs is faked");
    if (new Headers(init.headers).get("xi-api-key") !== FAKE_KEY)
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
      this.agents.set(id, stored);
      return Response.json({ agent_id: id });
    }
    if (path === "/convai/agents") {
      const search = url.searchParams.get("search") ?? "";
      const agents = [...this.agents]
        .filter(([, agent]) => !this.listLags && agent.name.includes(search))
        .map(([agent_id, { name }]) => ({ agent_id, name }));
      return Response.json({ agents, has_more: false, next_cursor: null });
    }
    if (path === "/convai/conversation/get-signed-url") {
      const id = url.searchParams.get("agent_id")!;
      if (!this.agents.has(id)) return Response.json({ detail: "not found" }, { status: 404 });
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
    if (frame.type === "conversation_initiation_client_data") {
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
      if (say) void this.reply([{ say }]);
    }
    if (frame.type === "user_message") {
      // The service reports a message as if it had been said.
      this.transcript(String(frame.text));
      void this.answer(`message:${frame.text}`);
    }
    if (frame.type === "client_tool_result") {
      const name = this.tools.get(String(frame.tool_call_id));
      this.tools.delete(String(frame.tool_call_id));
      void this.answer(`tool:${name}:${frame.result}`);
    }
  }

  private hear(audio: Buffer) {
    for (let at = 0; at < audio.length; at += 160) {
      const frame = audio.subarray(at, at + 160);
      const ms = frame.length / BYTES_PER_MS;
      if (mulawLoudness(frame) >= VOICE_LEVEL) {
        this.loudMs += ms;
        this.quietMs = 0;
        if (this.loudMs >= 100 && !this.ignored()) this.interrupt();
        continue;
      }
      this.quietMs += ms;
      if (this.quietMs < 200) continue;
      const spoke = this.loudMs >= 100;
      this.loudMs = 0;
      if (spoke) void this.phrase();
    }
  }

  private ignored() {
    const next = this.fake.spoken[0]?.toLowerCase().replace(/[^\p{L} ]/gu, "") ?? "";
    const terms = this.agent.conversation_config.turn.interruption_ignore_terms ?? [];
    return terms.includes(next);
  }

  private async phrase() {
    const words = this.fake.spoken.shift() ?? "...";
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
    await this.reply(this.fake.model(heard), this.fake.delays.think);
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
        this.send({
          type: "client_tool_call",
          client_tool_call: {
            tool_name: step.tool,
            tool_call_id: id,
            parameters: step.args ?? {},
            event_id: this.event,
            expects_response: true,
          },
        });
      } else await this.speak(step.say, turn.signal);
    }
    if (!waits && !turn.signal.aborted)
      this.send({
        type: "agent_response_complete",
        agent_response_complete_event: { event_id: this.event },
      });
  }

  private speaking?: { text: string; from: number };

  private async speak(text: string, signal: AbortSignal) {
    const event_id = ++this.event;
    const total = speechMs(text);
    const from = Math.max(performance.now(), this.playingUntil);
    this.speaking = { text, from };
    for (let sent = 0; sent < total; sent += CHUNK_MS) {
      if (signal.aborted) return;
      if (!sent) this.sentAt.push({ type: "audio", at: performance.now() });
      const ms = Math.min(CHUNK_MS, total - sent);
      this.playingUntil = Math.max(from + sent + ms, performance.now());
      this.send({
        type: "audio",
        audio_event: {
          audio_base_64: voiceSound(ms).toString("base64"),
          event_id,
          is_final: sent + ms >= total,
        },
      });
      if (!sent)
        this.send({
          type: "agent_response",
          agent_response_event: { agent_response: text, event_id },
        });
      await abortableDelay(ms / 4, signal);
    }
  }

  private interrupt() {
    const said = this.speaking;
    if (!said || performance.now() >= this.playingUntil) return;
    this.turn?.abort();
    this.speaking = undefined;
    this.playingUntil = 0;
    this.sentAt.push({ type: "interruption", at: performance.now() });
    this.send({ type: "interruption", interruption_event: { event_id: this.event } });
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
