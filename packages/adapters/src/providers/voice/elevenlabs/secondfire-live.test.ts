import type { RealtimeVoiceEvent, RealtimeVoiceSessionRequest } from "@secondfire/adapter-kit";
import { deferred } from "@secondfire/core/test-async";
import { getLogger } from "@secondfire/logging";
import { afterEach, expect, it, vi } from "vitest";
import { LIVE_VOICE_TOOLS } from "../../../calls/live-voice.tool-definition.js";
import { openElevenLive } from "./secondfire-live.js";
import { context, elevenFixture } from "./secondfire-live.test-support.js";

afterEach(() => vi.unstubAllGlobals());

function setup() {
  const fixture = elevenFixture();
  const events: RealtimeVoiceEvent[] = [];
  const request: RealtimeVoiceSessionRequest = {
    apiKey: fixture.apiKey,
    instructions: "",
    voiceId: "voice-test",
    tools: LIVE_VOICE_TOOLS,
    audioFormat: "pcm16_24k",
    delegation: { instructions: "", context: "recent chat" },
    onEvent: (event) => events.push(event),
  };
  return {
    ...fixture,
    events,
    start: (options?: Partial<RealtimeVoiceSessionRequest>) =>
      openElevenLive({ ...request, ...options }, context, fixture.connect),
  };
}

it("keeps credentials out of prompts and events, starts privately in Italian and deletes the temporary agent once", async () => {
  const { start, rest, frames, apiKey, events, hear } = setup();
  const session = await start();
  session.appendAudio("AQI=");
  hear("Ciao", 1);
  session.toolResult("1", "Risposta", true);
  await session.close();
  expect(rest.mock.calls.map(([, init]) => init.method)).toEqual(["POST", "GET", "DELETE"]);
  for (const [url, init] of rest.mock.calls) {
    expect(init.headers).toMatchObject({ "xi-api-key": apiKey });
    expect(JSON.stringify([url, init.body, frames, events])).not.toContain(apiKey);
  }
  const created = JSON.parse(String(rest.mock.calls[0]![1].body));
  expect(created.platform_settings).toEqual({
    auth: { enable_auth: true },
    privacy: { zero_retention_mode: true, record_voice: false },
  });
  expect(created.conversation_config).toMatchObject({
    agent: { language: "it" },
    tts: { voice_id: "voice-test" },
  });
  expect(JSON.stringify(created)).not.toContain("recent chat");
  expect(frames[0]).toMatchObject({ dynamic_variables: { bot_name: "Secondfire" } });
  expect(frames).toContainEqual({ user_audio_chunk: "AQI=" });
  expect(frames.at(-1)).toMatchObject({
    type: "user_message",
    text: expect.stringContaining("Risposta"),
  });
});

it.each([
  { message: "Zero retention mode requires an enterprise plan" },
  { code: "feature_not_available", param: "privacy.zero_retention_mode" },
])(
  "falls back to turns without retrying when the plan rejects zero retention (%#)",
  async (detail) => {
    const { start, rest } = setup();
    rest.mockResolvedValueOnce(Response.json({ detail }, { status: 403 }));
    await expect(start()).rejects.toMatchObject({
      name: "VoiceProviderRefusedError",
      status: 403,
      message: expect.stringContaining("La chiamata continua a turni"),
    });
    expect(rest).toHaveBeenCalledOnce();
  },
);

it("drops interrupted audio but accepts the next reply and answers pings", async () => {
  const { start, emit, frames, events } = setup();
  const session = await start({ language: "it-IT", botName: "Aurora" });
  expect(frames[0]).toMatchObject({ dynamic_variables: { bot_name: "Aurora" } });
  const play = (id: number) =>
    emit({ type: "audio", audio_event: { event_id: id, audio_base_64: "AQI=" } });
  session.instruct("Opening");
  play(1);
  emit({ type: "interruption", interruption_event: { event_id: 2 } });
  session.toolResult("1", "Result", true);
  play(1);
  play(2);
  emit({ type: "ping", ping_event: { event_id: 3 } });
  expect(frames.at(-1)).toEqual({ type: "pong", event_id: 3 });
  expect(events.map((e) => e.type)).toEqual(["audio", "speech_started", "audio"]);
  await session.close();
});

it("delegates each final utterance once, ignoring provider tools, drafts and echoed reports", async () => {
  const { start, emit, hear, events, frames } = setup();
  const session = await start();
  hear("Apri il documento", 1);
  hear("Apri il documento", 1);
  emit({ type: "tentative_user_transcript", user_transcription_event: { user_transcript: "Sì" } });
  emit({
    type: "client_tool_call",
    client_tool_call: { tool_name: "approve", parameters: { allow: true } },
  });
  session.toolResult("1", "Serve conferma", true);
  hear(String(frames.at(-1)?.text), 2);
  hear("Solo in lettura", 3);
  expect(events.filter((e) => e.type === "tool_call")).toEqual([]);
  expect(events.filter((e) => e.type === "delegation")).toHaveLength(2);
  expect(events.flatMap((e) => (e.type === "transcript" ? [e.text] : []))).toEqual([
    "Apri il documento",
    "Solo in lettura",
  ]);
  await session.close();
});

it("drops a premature denial and plays only the bot's checked answer", async () => {
  const { start, hear, emit, events } = setup();
  const session = await start();
  const say = (text: string, audio: string) => {
    emit({ type: "audio", audio_event: { audio_base_64: audio } });
    emit({ type: "agent_response", agent_response_event: { agent_response: text } });
  };
  hear("Sono arrivati nuovi lead?", 1);
  say("Non ho accesso.", "AAAA");
  session.toolResult("1", "Due lead.", true);
  say("Due lead.", "BBBB");
  await session.close();
  expect(
    events.filter((e) => e.type === "audio" || (e.type === "transcript" && e.speaker === "agent")),
  ).toEqual([
    { type: "audio", payload: "BBBB" },
    { type: "transcript", speaker: "agent", text: "Due lead.", relayed: true },
  ]);
});

it("refuses direct control and phone lines before contacting the service", async () => {
  const { start, rest } = setup();
  await expect(start({ delegation: undefined, tools: [] })).rejects.toThrow();
  await expect(start({ audioFormat: "pcmu_8k" })).rejects.toThrow();
  expect(rest).not.toHaveBeenCalled();
});

it("does not follow a foreign socket address or disclose it on failure", async () => {
  const { start, rest, apiKey } = setup();
  rest
    .mockResolvedValueOnce(Response.json({ agent_id: "agent_test" }))
    .mockResolvedValueOnce(Response.json({ signed_url: `wss://example.test/${apiKey}` }));
  await expect(start()).rejects.toThrow(expect.not.stringContaining(apiKey));
  expect(rest.mock.calls.at(-1)?.[1].method).toBe("DELETE");
});

it("removes an agent created during hangup without signing a call", async () => {
  const { start, rest } = setup();
  const controller = new AbortController();
  const opening = start({ signal: controller.signal });
  controller.abort();
  await expect(opening).rejects.toMatchObject({ name: "AbortError" });
  expect(rest.mock.calls.map(([, init]) => init.method)).toEqual(["POST", "DELETE"]);
});

it("discards error messages that quote credentials", async () => {
  const { start, rest, apiKey } = setup();
  rest.mockRejectedValueOnce(new Error(apiKey));
  await expect(start()).rejects.toThrow(expect.not.stringContaining(apiKey));
  expect(rest).toHaveBeenCalledOnce();
  rest.mockResolvedValueOnce(Response.json({ detail: apiKey }, { status: 403 }));
  await expect(start()).rejects.toThrow(expect.not.stringContaining(apiKey));
  expect(rest).toHaveBeenCalledTimes(2);
});

it.each([
  [401, "rejected that key"],
  [403, "speech permissions"],
  [402, "out of credit"],
  [429, "rate-limiting"],
  [503, "not responding"],
] as const)("keeps the original voice service guidance for HTTP %i", async (status, guidance) => {
  const { start, rest, apiKey } = setup();
  rest.mockResolvedValueOnce(Response.json({ detail: { message: apiKey } }, { status }));
  await expect(start()).rejects.toThrow(guidance);
});

it("reports only the first five validation issues with known fields and codes", async () => {
  const { start, rest, apiKey } = setup();
  const warn = vi.spyOn(getLogger(), "warn").mockImplementation(() => {});
  try {
    rest.mockResolvedValueOnce(
      Response.json(
        {
          detail: [
            {
              loc: ["body", "conversation_config", "tts", "voice_id", apiKey],
              type: "value_error",
              msg: apiKey,
              input: "voice-test",
            },
            { loc: ["privacy", "retention_days"], type: "int_parsing" },
            { loc: [apiKey], type: apiKey },
            { loc: ["auth", "enable_auth"], type: "bool_parsing" },
            { loc: ["name"], type: "string_too_long" },
            { loc: ["agent"], type: "dict_type" },
          ],
        },
        { status: 422 },
      ),
    );
    await expect(start({ language: "it-IT" })).rejects.toThrow("La chiamata continua a turni");
    expect(warn.mock.calls).toEqual([
      [
        expect.any(String),
        {
          step: "create",
          status: 422,
          issues: [
            { code: "value_error", field: "voice_id" },
            { code: "int_parsing", field: "retention_days" },
            { code: "unknown", field: "unknown" },
            { code: "bool_parsing", field: "enable_auth" },
            { code: "string_too_long", field: "name" },
          ],
        },
      ],
    ]);
    expect(rest).toHaveBeenCalledOnce();
  } finally {
    warn.mockRestore();
  }
});

it("distinguishes signing refusals and deletes the private agent without logging arbitrary values", async () => {
  const { start, rest, apiKey } = setup();
  const warn = vi.spyOn(getLogger(), "warn").mockImplementation(() => {});
  try {
    rest
      .mockResolvedValueOnce(Response.json({ agent_id: "agent_test" }))
      .mockResolvedValueOnce(
        Response.json(
          { detail: { code: "invalid_parameters", param: "agent_id", message: apiKey } },
          { status: 422 },
        ),
      );
    await expect(start({ language: "en" })).rejects.toThrow("The call will continue in turns");
    expect(warn.mock.calls).toEqual([
      [
        expect.any(String),
        {
          step: "sign",
          status: 422,
          code: "invalid_parameters",
          field: "agent_id",
        },
      ],
    ]);
    expect(rest.mock.calls.at(-1)?.[1].method).toBe("DELETE");
  } finally {
    warn.mockRestore();
  }
});

it.each([
  ["it-IT", "it", "Un attimo, guardo."],
  ["fr-FR", "fr", "Un instant, je regarde."],
])("prepares only the catalog line in the selected voice for %s", async (language, code, text) => {
  const fixture = setup();
  const pcm = Buffer.alloc(24_000, 1).toString("base64");
  const requests: unknown[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (!url.includes("/with-timestamps")) return fixture.rest(url, init);
    requests.push([url.split("/text-to-speech/")[1], JSON.parse(String(init.body))]);
    return Response.json({ audio_base64: pcm, normalized_alignment: { characters: [...text] } });
  });
  const session = await fixture.start({ language, cacheWait: (_v, _l, _t, render) => render() });
  expect(await session.waitClip).toBe(pcm);
  expect(requests).toEqual([
    [
      "voice-test/with-timestamps?output_format=pcm_24000",
      { text, language_code: code, model_id: "eleven_flash_v2_5" },
    ],
  ]);
  fixture.emit({ type: "audio", audio_event: { audio_base_64: "unrequested", event_id: 1 } });
  expect(fixture.events).toEqual([]);
  await session.close();
});

it("rejects a paid clip with extra words without opening the agent gate", async () => {
  const fixture = setup();
  const render = vi.fn(async () =>
    Response.json({
      audio_base64: "AQI=",
      normalized_alignment: { characters: ["Un attimo, guardo. Tutto fatto."] },
    }),
  );
  vi.stubGlobal("fetch", (url: string, init: RequestInit) =>
    url.includes("/with-timestamps") ? render() : fixture.rest(url, init),
  );
  const session = await fixture.start({ cacheWait: (_v, _l, _t, make) => make() });
  expect(await session.waitClip).toBeUndefined();
  expect(render).toHaveBeenCalledOnce();
  fixture.emit({ type: "audio", audio_event: { audio_base_64: "late", event_id: 2 } });
  expect(fixture.events).toEqual([]);
  await session.close();
});

it("finishes and saves an in-flight wait after the caller hangs up", async () => {
  const fixture = setup();
  const controller = new AbortController();
  const response = deferred<Response>();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (!url.includes("/with-timestamps")) return fixture.rest(url, init);
    const result = await response.promise;
    init.signal!.throwIfAborted();
    return result;
  });
  let saved: string | undefined;
  const session = await fixture.start({
    signal: controller.signal,
    cacheWait: async (_v, _l, _t, make) => {
      saved = await make();
      return saved;
    },
  });
  controller.abort();
  await session.close();
  response.resolve(
    Response.json({
      audio_base64: "AQI=",
      normalized_alignment: { characters: ["Un attimo, guardo."] },
    }),
  );
  await session.waitClip;
  expect(saved).toBe("AQI=");
});
