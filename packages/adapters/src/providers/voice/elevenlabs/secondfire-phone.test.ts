import { randomUUID } from "node:crypto";
import type {
  PhoneAgentSession,
  RealtimeVoiceEvent,
  RealtimeVoiceSessionRequest,
} from "@secondfire/adapter-kit";
import { getLogger } from "@secondfire/logging";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CALL_AGENT_TOOLS } from "../../../phone-calls/call-agent.tool-definition.js";
import { callbackTools } from "../../../phone-calls/callback/callback.tool-definition.js";
import { phoneOpening } from "../../../phone-calls/secondfire-phone-opening.prompt.js";
import { ElevenLabsVoiceProvider } from "./elevenlabs-voice.js";
import { context } from "./secondfire-live.test-support.js";
import { openElevenPhone } from "./secondfire-phone.js";
import { FAKE_KEY, FakeElevenLabs, voiceSound } from "./secondfire-phone.test-support.js";
import { ELEVEN_PHONE_MODELS, elevenPhoneAgents } from "./secondfire-phone-agent.js";

const INSTRUCTIONS = "Goal: confirm the invented quote 00749 with Marta.";
const tools = [
  ...CALL_AGENT_TOOLS,
  ...callbackTools({ fields: [{ name: "desks", type: "number" }] }),
];
let eleven: FakeElevenLabs;

beforeEach(() => {
  eleven = new FakeElevenLabs();
});
afterEach(() => eleven.close());

const identity = (callId = "call-1") => ({
  callId,
  proof: randomUUID().replaceAll("-", ""),
  startedAt: Date.now(),
});

const makeAgent = (mine = identity()) =>
  elevenPhoneAgents.create({
    ...mine,
    apiKey: FAKE_KEY,
    voiceId: "voice_second",
    language: "it",
    tools,
    maxSeconds: 3_600,
  });

const phoneAgent = async (extra: Partial<PhoneAgentSession> = {}): Promise<PhoneAgentSession> => ({
  id: await makeAgent(),
  provider: "elevenlabs",
  apiKey: FAKE_KEY,
  language: "it",
  ...extra,
});

async function open(extra: Partial<RealtimeVoiceSessionRequest> = {}) {
  const events: RealtimeVoiceEvent[] = [];
  const session = await openElevenPhone(
    {
      apiKey: FAKE_KEY,
      instructions: INSTRUCTIONS,
      tools,
      onEvent: (event) => events.push(event),
      phoneAgent: await phoneAgent(),
      ...extra,
    },
    context,
    eleven.connect,
  );
  const line = eleven.conversation;
  const of = (type: RealtimeVoiceEvent["type"]) => events.filter((event) => event.type === type);
  let event = 100;
  return {
    session,
    events,
    of,
    line,
    sent: (type: string) => line.frames.filter((frame) => frame.type === type),
    /** One whole reply, or only its first sound. */
    says(text: string, { ms = 20, final = true } = {}) {
      const event_id = ++event;
      line.send({
        type: "audio",
        audio_event: {
          audio_base_64: voiceSound(ms).toString("base64"),
          event_id,
          is_final: final,
        },
      });
      if (final)
        line.send({
          type: "agent_response",
          agent_response_event: { agent_response: text, event_id },
        });
      return event_id;
    },
    interrupts: (event_id: number) =>
      line.send({ type: "interruption", interruption_event: { event_id } }),
    calls: (tool_name: string, tool_call_id: string, parameters = {}) =>
      line.send({
        type: "client_tool_call",
        client_tool_call: { tool_name, tool_call_id, parameters },
      }),
    completes: (event_id: number) =>
      line.send({ type: "agent_response_complete", agent_response_complete_event: { event_id } }),
  };
}

it("keeps what the call is about out of the stored agent and gives it to the conversation", async () => {
  const opening = phoneOpening("it", "Anna Prova");
  await open({ phoneAgent: await phoneAgent({ opening }) });
  const created = eleven.requests.find(({ path }) => path === "/convai/agents/create")!.body!;
  expect(JSON.stringify(created)).not.toMatch(/00749|Marta|Anna/);
  expect(created.platform_settings.privacy).toEqual({
    zero_retention_mode: true,
    record_voice: false,
  });
  expect(created.conversation_config.tts.voice_id).toBe("voice_second");
  const { agent } = eleven.conversation.opening!.conversation_config_override;
  expect(agent.prompt.prompt).toContain(INSTRUCTIONS);
  expect(agent.first_message).toBe(
    "Salve, sono un assistente di intelligenza artificiale e chiamo per conto di Anna Prova. La chiamata viene trascritta. Ha un momento?",
  );
});

it("opens the call's own agent from the ElevenLabs provider, never the app's", async () => {
  const id = await makeAgent();
  const missing = await phoneAgent({ id: `${id}x` });
  const before = eleven.requests.length;
  await new ElevenLabsVoiceProvider()
    .openRealtimeSession(
      {
        apiKey: FAKE_KEY,
        instructions: INSTRUCTIONS,
        tools,
        onEvent: vi.fn(),
        phoneAgent: missing,
      },
      context,
    )
    .catch(() => {});
  expect(eleven.requests.slice(before).map(({ path }) => path)).toEqual([
    "/convai/conversation/get-signed-url",
  ]);
});

const check = async () =>
  elevenPhoneAgents.confirm({ apiKey: FAKE_KEY, agentId: await makeAgent() });

it("refuses an account that does not grant zero retention, or grants it only in words", async () => {
  eleven.retention = "refused";
  await expect(makeAgent()).rejects.toMatchObject({ problem: "retention", uncertain: false });
  eleven.retention = "ignored";
  await expect(check()).rejects.toMatchObject({ problem: "retention" });
});

it("names the language model itself and refuses an agent stored with another", async () => {
  await expect(check()).resolves.toEqual({
    url: expect.stringContaining("token=fake"),
    expiresAt: expect.any(Number),
  });
  const [stored] = [...eleven.agents.values()];
  expect(ELEVEN_PHONE_MODELS).toContain(stored!.conversation_config.agent.prompt.llm);
  // A replacement the provider picks by itself could be one that keeps data.
  expect(stored!.conversation_config.agent.prompt.backup_llm_config.preference).toBe("override");
  eleven.forcedModel = "some-other-model";
  await expect(check()).rejects.toMatchObject({ problem: "model" });
});

it("refuses an agent whose conversation cannot be opened", async () => {
  eleven.signStatus = 403;
  await expect(check()).rejects.toMatchObject({ problem: "key" });
});

it("finds only the agent that carries the proof of its own attempt", async () => {
  const [mine, other] = [identity(), identity()];
  const id = await makeAgent(mine);
  await makeAgent(other);
  // A copy someone made by hand keeps the name and the tag, at another time.
  const copy = structuredClone(eleven.agents.get(id)!);
  eleven.agents.set("agent_copy", {
    ...copy,
    created_at_unix_secs: copy.created_at_unix_secs! + 3_600,
  });
  eleven.agents.set("agent_namesake", { ...copy, tags: [] });
  const find = () => elevenPhoneAgents.find({ ...mine, apiKey: FAKE_KEY });
  await expect(find()).resolves.toEqual({ ids: [id] });
  await expect(elevenPhoneAgents.remove({ apiKey: FAKE_KEY, agentId: id })).resolves.toBe(
    "removed",
  );
  expect([...eleven.agents.keys()]).toEqual(
    expect.arrayContaining(["agent_copy", "agent_namesake"]),
  );
  expect(eleven.agents.size).toBe(3);
  eleven.key = null;
  await expect(find()).resolves.toBe("denied");
  await expect(elevenPhoneAgents.remove({ apiKey: FAKE_KEY, agentId: id })).resolves.toBe("denied");
});

it("clears the line at each interruption, even after one that had no words", async () => {
  const call = await open();
  for (const round of [1, 2]) {
    const id = call.says("Una risposta lunga", { ms: 4_000, final: false });
    await vi.waitFor(() => expect(call.of("audio")).toHaveLength(round));
    call.interrupts(id);
    await vi.waitFor(() => expect(call.of("speech_started")).toHaveLength(round));
    call.line.transcript("...");
  }
  // Audio of the reply that was cut off can still be on its way.
  call.line.send({
    type: "audio",
    audio_event: { audio_base_64: voiceSound(20).toString("base64"), event_id: 101 },
  });
  call.says("Mi dica.");
  await vi.waitFor(() => expect(call.of("transcript")).toHaveLength(1));
  expect(call.of("audio")).toHaveLength(3);
});

it("lets a short yes over a reply pass without clearing the line", async () => {
  const call = await open();
  call.says("Una risposta lunga", { ms: 4_000 });
  call.line.transcript("mh mh, sì");
  await vi.waitFor(() =>
    expect(call.of("transcript")).toContainEqual(
      expect.objectContaining({ speaker: "party", text: "mh mh, sì" }),
    ),
  );
  expect(call.of("speech_started")).toEqual([]);
});

it("is heard after its tools only when one of them wanted an answer", async () => {
  const call = await open();
  call.calls("press_keys", "keys", { digits: "1" });
  await vi.waitFor(() => expect(call.of("tool_call")).toHaveLength(1));
  call.session.toolResult("keys", "Pressed.", false);
  call.completes(call.says("Ho premuto uno."));
  call.calls("ask_user", "ask", { question: "Il codice?" });
  call.calls("press_keys", "more", { digits: "2" });
  await vi.waitFor(() => expect(call.of("tool_call")).toHaveLength(3));
  expect(call.of("audio")).toEqual([]);
  call.session.toolResult("ask", "Asked.", true);
  call.session.toolResult("more", "Pressed.", false);
  call.says("Un attimo, chiedo.");
  await vi.waitFor(() =>
    expect(call.of("transcript")).toEqual([
      expect.objectContaining({ speaker: "agent", text: "Un attimo, chiedo." }),
    ]),
  );
});

it("sends an answer of any type as text and marks it for reading back", async () => {
  const call = await open();
  const { tools: stored } = eleven.requests.find(({ path }) => path === "/convai/agents/create")!
    .body!.conversation_config.agent.prompt;
  expect(stored.find(({ name }) => name === "save_answer")?.parameters.properties.value).toEqual({
    type: "string",
    description: expect.any(String),
  });
  call.calls("save_answer", "save", { field: "desks", value: "3" });
  await vi.waitFor(() =>
    expect(call.of("tool_call")).toEqual([
      expect.objectContaining({
        arguments: JSON.stringify({ field: "desks", value: "3", asText: true }),
      }),
    ]),
  );
});

it("hands over the owner's messages one per turn, never as the other person's words", async () => {
  const call = await open();
  call.calls("ask_user", "ask", { question: "Il codice?" });
  await vi.waitFor(() => expect(call.of("tool_call")).toHaveLength(1));
  call.session.instruct("Il codice è 00749.");
  call.session.instruct("Chiudi tra un minuto.");
  call.session.toolResult("ask", "Asked.", true);
  const id = call.says("Un attimo.");
  await vi.waitFor(() => expect(call.of("transcript")).toHaveLength(1));
  expect(call.sent("user_message")).toEqual([]);
  call.completes(id);
  await vi.waitFor(() => expect(call.sent("user_message")).toHaveLength(1));
  expect(call.sent("user_message")[0]!.text).toMatch(/^\[system [\w-]+\] Il codice è 00749\.$/);
  call.completes(call.says("Il codice è zero zero sette quattro nove."));
  await vi.waitFor(() => expect(call.sent("user_message")).toHaveLength(2));
  await vi.waitFor(() => expect(call.of("transcript")).toHaveLength(2));
  expect(call.of("transcript")).not.toContainEqual(expect.objectContaining({ speaker: "party" }));
});

it("never sends phone audio to an agent with another format", async () => {
  const id = await makeAgent();
  eleven.agents.get(id)!.conversation_config.asr.user_input_audio_format = "pcm_16000" as never;
  await expect(open({ phoneAgent: await phoneAgent({ id }) })).rejects.toThrow();
});

it("answers a repeated tool call once, so it holds back nothing that follows", async () => {
  const call = await open();
  call.calls("press_keys", "keys", { digits: "1" });
  await vi.waitFor(() => expect(call.of("tool_call")).toHaveLength(1));
  call.session.toolResult("keys", "Pressed.", false);
  call.calls("press_keys", "keys", { digits: "1" });
  call.completes(call.says("Ho premuto uno."));
  call.session.instruct("Chiudi subito.");
  await vi.waitFor(() => expect(call.sent("user_message")).toHaveLength(1));
  expect(call.of("tool_call")).toHaveLength(1);
});

it("writes down only error codes it knows, never text it was sent", async () => {
  const warn = vi.spyOn(getLogger(), "warn");
  const call = await open();
  for (const code of ["FRASE_DI_PROVA", 1008, 123_456])
    call.line.send({ type: "client_error", error_event: { code, message: "FRASE_DI_PROVA" } });
  await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(3));
  expect(warn.mock.calls.map(([, details]) => details)).toEqual([
    { code: undefined },
    { code: 1008 },
    { code: undefined },
  ]);
  warn.mockRestore();
});

it("opens with the address it was given and asks for another only when that one fails", async () => {
  const agent = await phoneAgent();
  const address = await elevenPhoneAgents.confirm({ apiKey: FAKE_KEY, agentId: agent.id });
  const signed = () => eleven.requests.filter(({ path }) => path.includes("signed-url")).length;
  const before = signed();
  await open({ phoneAgent: { ...agent, address } });
  expect(signed()).toBe(before);
  await open({ phoneAgent: { ...agent, address: { ...address, expiresAt: Date.now() - 1 } } });
  expect(signed()).toBe(before + 1);
});

describe("before the introduction has been heard", () => {
  const opening = { ...phoneOpening("it", "Anna Prova") };
  const introduced = (call: Awaited<ReturnType<typeof open>>) =>
    vi.waitFor(
      () =>
        expect(call.of("transcript")).toContainEqual(
          expect.objectContaining({ speaker: "agent", text: opening.text }),
        ),
      { timeout: 5_000 },
    );
  const opened = async () => open({ phoneAgent: await phoneAgent({ opening }) });

  it("holds back every proposal, question and tool until the line has played it", async () => {
    const call = await opened();
    await introduced(call);
    const before = call.of("audio").length;
    call.calls("ask_user", "early", { question: "Posso?" });
    call.says("Le prometto una visita domani.");
    call.line.transcript("Pronto?");
    await vi.waitFor(() =>
      expect(call.of("transcript")).toContainEqual(expect.objectContaining({ text: "Pronto?" })),
    );
    expect(call.of("audio")).toHaveLength(before);
    expect(call.of("tool_call")).toEqual([]);
    call.session.played!("another line");
    expect(call.of("tool_call")).toEqual([]);
    call.session.played!(opening.text);
    expect(call.of("tool_call")).toHaveLength(1);
    expect(call.of("audio")).toHaveLength(before + 1);
  });

  it("answers what was said over it when the service only ends its own reply", async () => {
    const call = await opened();
    call.line.transcript("Chi parla?");
    await introduced(call);
    call.line.send({
      type: "agent_response_complete",
      agent_response_complete_event: { event_id: 1 },
    });
    // Another round trip, so that the end of the reply has arrived.
    call.line.transcript("Pronto?");
    await vi.waitFor(() =>
      expect(call.of("transcript")).toContainEqual(expect.objectContaining({ text: "Pronto?" })),
    );
    call.session.played!(opening.text);
    await vi.waitFor(
      () =>
        expect(call.line.frames).toContainEqual(
          expect.objectContaining({ text: expect.stringContaining('"Chi parla?"') }),
        ),
      { timeout: 3_000 },
    );
  });

  it("waits at the end only for words that have not arrived", async () => {
    const call = await opened();
    const written = async () => {
      const from = performance.now();
      await call.session.finishInput!();
      return performance.now() - from;
    };
    for (let i = 0; i < 10; i++) call.session.appendAudio(voiceSound(20).toString("base64"));
    call.line.transcript("Pronto?");
    await vi.waitFor(() =>
      expect(call.of("transcript")).toContainEqual(expect.objectContaining({ text: "Pronto?" })),
    );
    expect(await written()).toBeLessThan(500);
    for (let i = 0; i < 10; i++) call.session.appendAudio(voiceSound(20).toString("base64"));
    eleven.spoken.push("Un'ultima cosa.");
    await written();
    expect(call.of("transcript")).toContainEqual(
      expect.objectContaining({ text: "Un'ultima cosa." }),
    );
  });

  it("obeys a request never to be called again at once", async () => {
    const call = await opened();
    call.calls("stop_callbacks", "stop", {});
    await vi.waitFor(() => expect(call.of("tool_call")).toHaveLength(1));
  });

  it.each([{ correction: true }, { correction: false }])(
    "starts over in a new conversation when it was cut off with %o, and keeps what was said",
    async ({ correction }) => {
      eleven.cutsIntroductions = [{ afterMs: 300, correction }];
      const call = await opened();
      call.line.transcript("Aspetti!");
      await vi.waitFor(() => expect(eleven.conversations).toHaveLength(2), { timeout: 5_000 });
      expect(call.session.appendAudio(voiceSound(20).toString("base64"))).toBe(true);
      await introduced(call);
      expect(eleven.conversation.opening!.conversation_config_override.agent.first_message).toBe(
        opening.text,
      );
      // What the line still held of the first one is thrown away before the second begins.
      expect(call.of("speech_started").length).toBeGreaterThan(0);
      call.session.played!(opening.text);
      await vi.waitFor(() =>
        expect(eleven.conversation.frames).toContainEqual(
          expect.objectContaining({
            type: "user_message",
            text: expect.stringContaining('"Aspetti!"'),
          }),
        ),
      );
    },
  );

  it("gives up after three attempts instead of going on without it", async () => {
    eleven.cutsIntroductions = Array.from({ length: 5 }, () => ({ afterMs: 100 }));
    const call = await opened();
    await vi.waitFor(() => expect(call.of("closed")).toHaveLength(1), { timeout: 5_000 });
    expect(call.of("closed")[0]).toMatchObject({ error: expect.any(String) });
    expect(eleven.conversations).toHaveLength(3);
    expect(call.of("tool_call")).toEqual([]);
  });
});
