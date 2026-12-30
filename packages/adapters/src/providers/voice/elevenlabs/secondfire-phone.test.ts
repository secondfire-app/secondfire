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
import type { Fault } from "./secondfire-phone.test-support.js";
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

const makeAgent = () =>
  elevenPhoneAgents.create({
    callId: "call-1",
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
    says(text: string, { ms = 20, final = true, event_id = ++event } = {}) {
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
  const opening = { ...phoneOpening("it", "Anna Prova"), listener: "new" as const };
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
    "Salve, sono un assistente di intelligenza artificiale e chiamo per conto di Anna Prova. La chiamata viene trascritta.",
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

it.each([
  { llm: ELEVEN_PHONE_MODELS[1] },
  { order: [] },
  { order: [ELEVEN_PHONE_MODELS[0]] },
  { order: [...ELEVEN_PHONE_MODELS].reverse() },
])("refuses a main and backup model other than the pair it asked for: %o", async (stored) => {
  eleven.forcedModel = stored.llm;
  eleven.forcedBackup = stored.order;
  await expect(check()).rejects.toMatchObject({ problem: "model" });
});

it("refuses an agent whose conversation cannot be opened", async () => {
  eleven.signStatus = 403;
  await expect(check()).rejects.toMatchObject({ problem: "key" });
});

it("removes an agent only by its id, and says when the key no longer opens the account", async () => {
  const id = await makeAgent();
  // The account cannot show which of its agents this is: a copy made by hand has the same name.
  const copy = await makeAgent();
  const remove = () => elevenPhoneAgents.remove({ apiKey: FAKE_KEY, agentId: id });
  await expect(remove()).resolves.toBe("removed");
  expect([...eleven.agents.keys()]).toEqual([copy]);
  eleven.key = null;
  await expect(remove()).resolves.toBe("denied");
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

it("asks for an answer of any type as text, and hands it over as it came", async () => {
  const call = await open();
  const { tools: stored } = eleven.requests.find(({ path }) => path === "/convai/agents/create")!
    .body!.conversation_config.agent.prompt;
  expect(stored.find(({ name }) => name === "save_answer")?.parameters.properties.value).toEqual({
    type: "string",
    description: expect.any(String),
  });
  const saved = { field: "desks", value: "3" };
  call.calls("save_answer", "save", saved);
  await vi.waitFor(() =>
    expect(call.of("tool_call")).toEqual([
      expect.objectContaining({ arguments: JSON.stringify(saved) }),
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
  const opening = { ...phoneOpening("it", "Anna Prova"), listener: "new" as const };
  type Call = Awaited<ReturnType<typeof open>>;
  const opened = async (listener: "new" | "told" | "held" = "new") =>
    open({ phoneAgent: await phoneAgent({ opening: { ...opening, listener } }) });
  /** The service has declared its sound complete, and all of it was handed over. */
  const complete = (call: Call, times = 1) =>
    vi.waitFor(
      () => expect(call.of("introduction").filter((event) => "sound" in event)).toHaveLength(times),
      { timeout: 9_000 },
    );
  const says = (call: Call, text: string) =>
    vi.waitFor(() =>
      expect(call.of("transcript")).toContainEqual(expect.objectContaining({ text })),
    );
  const told = (text: string) =>
    vi.waitFor(
      () =>
        expect(eleven.conversation.frames).toContainEqual(
          expect.objectContaining({ type: "user_message", text: expect.stringContaining(text) }),
        ),
      { timeout: 3_000 },
    );

  it("holds back every proposal, question and tool until it is confirmed", async () => {
    const call = await opened();
    await complete(call);
    const before = call.of("audio").length;
    call.calls("ask_user", "early", { question: "Posso?" });
    call.says("Le prometto una visita domani.");
    call.line.transcript("Pronto?");
    await says(call, "Pronto?");
    expect(call.of("audio")).toHaveLength(before);
    expect(call.of("tool_call")).toEqual([]);
    expect(call.sent("user_message")).toEqual([]);
    expect(call.session.introduced!()).toBe(opening.text);
    expect(call.of("tool_call")).toHaveLength(1);
    expect(call.of("audio")).toHaveLength(before + 1);
  });

  it("asks for a moment only after it", async () => {
    const call = await opened();
    await complete(call);
    expect(call.sent("user_message")).toEqual([]);
    call.session.introduced!();
    await told(`"${opening.question}"`);
  });

  it.each(["with_sound", "after_sound", "never"] as const)(
    "gives its words only when the service did, here %s",
    async (words) => {
      eleven.words = words;
      const call = await opened();
      await complete(call);
      // Another round trip, so that the words are here if they were sent.
      call.line.transcript("Pronto?");
      await says(call, "Pronto?");
      expect(call.session.introduced!()).toBe(words === "never" ? undefined : opening.text);
      const said = call
        .of("transcript")
        .filter((line) => "speaker" in line && line.speaker === "agent");
      expect(said).toEqual([]);
    },
  );

  it("leaves words that arrive late out of the next reply", async () => {
    eleven.words = "never";
    const call = await opened();
    await complete(call);
    call.session.introduced!();
    for (const event_id of [1, undefined])
      call.line.send({
        type: "agent_response",
        agent_response_event: { agent_response: opening.text, event_id },
      });
    call.says("Mi dica.");
    await says(call, "Mi dica.");
  });

  it.each<[string, Fault]>([
    ["the service cut it off", { cut: 300, correction: true }],
    ["the service cut it off without a word", { cut: 300, correction: false }],
    ["the service said something else", { says: "Salve, le offro uno sconto." }],
    ["the rest of its sound was another turn", { otherTurn: 400 }],
    ["its sound stopped halfway", { stops: 400 }],
    ["its sound was never declared complete", "undeclared"],
  ])(
    "starts over in a new conversation when %s",
    async (_, fault) => {
      eleven.faults = [fault];
      const call = await opened();
      call.line.transcript("Aspetti!");
      await vi.waitFor(() => expect(eleven.conversations).toHaveLength(2), { timeout: 9_000 });
      // Its words can still show that a sound declared complete was not the introduction.
      const wrong = typeof fault === "object" && "says" in fault ? 1 : 0;
      expect(call.of("introduction").filter((event) => "sound" in event)).toHaveLength(wrong);
      expect(call.session.appendAudio(voiceSound(20).toString("base64"))).toBe(true);
      await complete(call, wrong + 1);
      expect(eleven.conversation.opening!.conversation_config_override.agent.first_message).toBe(
        opening.text,
      );
      // What the line still held of the first one is thrown away before the second begins.
      expect(call.of("speech_started").length).toBeGreaterThan(0);
      call.session.introduced!();
      await told('"Aspetti!"');
    },
    20_000,
  );

  it("counts as whole at the end of its own turn when its last sound was not marked", async () => {
    eleven.faults = ["unmarked"];
    const call = await opened();
    await complete(call);
    expect(eleven.conversations).toHaveLength(1);
    expect(call.session.introduced!()).toBe(opening.text);
  });

  it.each<[string, number, number, string[] | undefined]>([
    ["another turn ended", 7, 4_000, undefined],
    ["its sound is too short for its words", 1, 1_000, undefined],
    ["the letters in its sound are not all of it", 1, 4_000, ["S", "a", "l", "v", "e"]],
  ])("is not whole when %s", async (_, ended, ms, chars) => {
    eleven.faults = [{ stops: 0 }];
    const call = await opened();
    // The turn that brought no sound ends first.
    await new Promise((resolve) => setTimeout(resolve, 100));
    call.line.send({
      type: "audio",
      audio_event: {
        audio_base_64: voiceSound(ms).toString("base64"),
        event_id: 1,
        alignment: chars && { chars },
      },
    });
    call.completes(ended);
    await vi.waitFor(() => expect(eleven.conversations).toHaveLength(2), { timeout: 9_000 });
    expect(call.of("introduction")).toEqual([]);
  });

  it("drops its own sound that comes after its declared end, before and after it was heard", async () => {
    const call = await opened();
    await complete(call);
    const before = call.of("audio").length;
    const late = () => call.says("", { event_id: 1, final: false });
    late();
    call.line.transcript("Pronto?");
    await says(call, "Pronto?");
    call.session.introduced!();
    late();
    call.says("Mi dica.");
    await says(call, "Mi dica.");
    expect(call.of("audio")).toHaveLength(before + 1);
  });

  it("gives up after three attempts instead of going on without it", async () => {
    eleven.faults = Array.from({ length: 5 }, () => ({ cut: 100 }));
    const call = await opened();
    await vi.waitFor(() => expect(call.of("closed")).toHaveLength(1), { timeout: 5_000 });
    expect(call.of("closed")[0]).toMatchObject({ error: expect.any(String) });
    expect(eleven.conversations).toHaveLength(3);
    expect(call.of("tool_call")).toEqual([]);
  });

  it("answers what was said over it when the service only ends its own reply", async () => {
    const call = await opened();
    call.line.transcript("Chi parla?");
    await complete(call);
    call.completes(1);
    // Another round trip, so that the end of the reply has arrived.
    call.line.transcript("Pronto?");
    await says(call, "Pronto?");
    call.session.introduced!();
    await told('"Chi parla?"');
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
    await says(call, "Pronto?");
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

  it("is due again before a word reaches whoever the keys lead to", async () => {
    const call = await opened("told");
    call.calls("press_keys", "keys", { digits: "2" });
    await vi.waitFor(() => expect(call.of("tool_call")).toHaveLength(1));
    call.session.toolResult("keys", "Pressed.", false);
    // What it says of the keys is for nobody. It may press more, but not propose anything.
    call.completes(call.says("Ho premuto due."));
    call.calls("available_times", "times");
    call.calls("press_keys", "more", { digits: "1" });
    await vi.waitFor(() => expect(call.of("tool_call")).toHaveLength(2));
    call.session.toolResult("more", "Pressed.", false);
    expect(call.sent("client_tool_result")).toContainEqual(
      expect.objectContaining({ tool_call_id: "times", is_error: true }),
    );
    expect(eleven.conversations).toHaveLength(1);
    call.line.transcript("Ufficio, dica.");
    await says(call, "Ufficio, dica.");
    call.says("Le propongo martedì.");
    await complete(call);
    expect(eleven.conversations).toHaveLength(2);
    call.session.introduced!();
    await told('"Ufficio, dica."');
  });

  const voice = (call: Call) => call.session.appendAudio(voiceSound(200).toString("base64"));

  it.each(["Pronto?", "Ufficio, dica.", "Sono Luca.", "Hello?"])(
    "is said again at once to whoever answers afterwards with: %s",
    async (greeting) => {
      const call = await opened("told");
      call.says("Le propongo martedì.", { ms: 4_000 });
      await vi.waitFor(() => expect(call.of("audio")).toHaveLength(1));
      call.line.transcript(greeting);
      call.says("Le propongo mercoledì.");
      await complete(call);
      expect(eleven.conversations).toHaveLength(2);
      const from = call.events.findIndex((event) => event.type === "introduction");
      // What the line still held of the proposal was thrown away before.
      expect(call.events.slice(0, from)).toContainEqual(
        expect.objectContaining({ type: "speech_started" }),
      );
      expect(JSON.stringify(call.of("transcript"))).not.toContain("mercoledì");
      call.session.introduced!();
      await told(`"${greeting}"`);
    },
  );

  it.each(["told", "new"] as const)(
    "waits in silence for the next voice once they are fetching somebody (%s)",
    async (listener) => {
      const call = await opened(listener);
      call.line.transcript("Le passo il collega.");
      await vi.waitFor(() => expect(call.of("listener_left")).toHaveLength(1));
      const before = call.of("audio").length;
      call.session.instruct("Il codice è 00749.");
      call.says("Grazie, le propongo martedì.");
      call.line.transcript("Attenda in linea.");
      await says(call, "Attenda in linea.");
      expect(call.of("audio")).toHaveLength(before);
      expect(call.sent("user_message")).toEqual([]);
      expect(eleven.conversations).toHaveLength(1);
      call.line.transcript("Eccomi.");
      await complete(call);
      expect(eleven.conversations).toHaveLength(2);
      call.session.introduced!();
      await told('"Eccomi."');
    },
  );

  it("is repeated once for a mistake, not at every sentence", async () => {
    const call = await opened("told");
    call.line.transcript("Sono Marta, mi dica.");
    await complete(call);
    call.session.introduced!();
    for (const text of ["Sono Marta.", "Sì, martedì va bene.", "Sono libera alle tre."]) {
      eleven.conversation.transcript(text);
      await says(call, text);
    }
    expect(eleven.conversations).toHaveLength(2);
  });

  it("is not repeated for a greeting said over it and written down late", async () => {
    const call = await opened();
    voice(call);
    await complete(call);
    call.session.introduced!();
    call.line.transcript("Pronto?");
    await says(call, "Pronto?");
    expect(eleven.conversations).toHaveLength(1);
    voice(call);
    call.line.transcript("Pronto?");
    await vi.waitFor(() => expect(eleven.conversations).toHaveLength(2));
  });

  it("ends with a call on which it is never heard", async () => {
    const call = await opened("told");
    for (let times = 1; times <= 3; times++) {
      eleven.conversation.transcript("Pronto?");
      await complete(call, times);
      call.session.introduced!();
    }
    eleven.conversation.transcript("Pronto?");
    await vi.waitFor(() => expect(call.of("closed")).toHaveLength(1));
    expect(eleven.conversations).toHaveLength(4);
  });

  it("waits on hold for someone to answer, whatever is heard meanwhile", async () => {
    const call = await opened("held");
    expect(call.line.opening!.conversation_config_override.agent.first_message).toBe("");
    call.line.transcript("Resti in linea.");
    await says(call, "Resti in linea.");
    call.says("Resto in attesa.");
    call.calls("person_answered", "answered");
    await vi.waitFor(() => expect(call.of("tool_call")).toHaveLength(1));
    expect(call.of("audio")).toEqual([]);
    expect(eleven.conversations).toHaveLength(1);
    call.session.introduce!();
    await complete(call);
    expect(eleven.conversations).toHaveLength(2);
  });
});
