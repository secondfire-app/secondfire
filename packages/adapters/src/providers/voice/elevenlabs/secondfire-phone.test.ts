import type { RealtimeVoiceEvent, RealtimeVoiceSessionRequest } from "@secondfire/adapter-kit";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CALL_AGENT_TOOLS } from "../../../phone-calls/call-agent.tool-definition.js";
import { callbackTools } from "../../../phone-calls/callback/callback.tool-definition.js";
import { phoneOpening } from "../../../phone-calls/secondfire-phone-opening.prompt.js";
import { ElevenLabsVoiceProvider } from "./elevenlabs-voice.js";
import { context } from "./secondfire-live.test-support.js";
import { openElevenPhone } from "./secondfire-phone.js";
import { FAKE_KEY, FakeElevenLabs, voiceSound } from "./secondfire-phone.test-support.js";
import { elevenPhoneAgents } from "./secondfire-phone-agent.js";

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

const makeAgent = (callId = "call-1") =>
  elevenPhoneAgents.create({
    apiKey: FAKE_KEY,
    callId,
    voiceId: "voice_second",
    language: "it",
    tools,
    maxSeconds: 3_600,
  });

async function open(extra: Partial<RealtimeVoiceSessionRequest> = {}) {
  const events: RealtimeVoiceEvent[] = [];
  const session = await openElevenPhone(
    {
      apiKey: FAKE_KEY,
      instructions: INSTRUCTIONS,
      tools,
      onEvent: (event) => events.push(event),
      phoneAgent: { id: await makeAgent(), language: "it" },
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
  const opening = phoneOpening("it", "Anna Prova")!;
  await open({ phoneAgent: { id: await makeAgent(), language: "it", opening } });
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
  const before = eleven.requests.length;
  await new ElevenLabsVoiceProvider()
    .openRealtimeSession(
      {
        apiKey: FAKE_KEY,
        instructions: INSTRUCTIONS,
        tools,
        onEvent: vi.fn(),
        phoneAgent: { id: `${id}x`, language: "it" },
      },
      context,
    )
    .catch(() => {});
  expect(eleven.requests.slice(before).map(({ path }) => path)).toEqual([
    "/convai/conversation/get-signed-url",
  ]);
});

it.each(["refused", "ignored"] as const)(
  "makes no agent when zero retention is %s",
  async (retention) => {
    eleven.retention = retention;
    await expect(makeAgent()).rejects.toMatchObject({ problem: "retention" });
    expect(eleven.agents.size).toBe(0);
  },
);

it("removes only the agents of the call", async () => {
  await makeAgent("call-1");
  await makeAgent("call-1");
  const other = await makeAgent("call-10");
  await expect(elevenPhoneAgents.remove({ apiKey: FAKE_KEY, callId: "call-1" })).resolves.toBe(
    true,
  );
  expect([...eleven.agents.keys()]).toEqual([other]);
  eleven.deleteStatus = 500;
  await expect(elevenPhoneAgents.remove({ apiKey: FAKE_KEY, callId: "call-10" })).resolves.toBe(
    false,
  );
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

it("asks for the notice again only when the caller cut it off", async () => {
  const opening = phoneOpening("it", "Anna Prova")!;
  for (const [heard, asked] of [
    ["Salve, sono un assistente", 1],
    [`Salve, sono un assistente. ${opening.notice} Ha un`, 0],
  ] as const) {
    const call = await open({
      phoneAgent: { id: await makeAgent(), language: "it", opening },
    });
    await vi.waitFor(() => expect(call.of("audio").length).toBeGreaterThan(0));
    call.interrupts(1);
    call.line.send({
      type: "agent_response_correction",
      agent_response_correction_event: { corrected_agent_response: heard },
    });
    call.calls("ask_user", "later", {});
    await vi.waitFor(() => expect(call.of("tool_call")).toHaveLength(1));
    call.session.toolResult("later", "Asked.", true);
    await vi.waitFor(() => expect(call.sent("client_tool_result")).toHaveLength(1));
    expect(call.sent("contextual_update")).toHaveLength(asked);
  }
});

it("never sends phone audio to an agent with another format", async () => {
  const id = await makeAgent();
  eleven.agents.get(id)!.conversation_config.asr.user_input_audio_format = "pcm_16000" as never;
  await expect(open({ phoneAgent: { id, language: "it" } })).rejects.toThrow();
});
