import type { RealtimeVoiceSession } from "@secondfire/adapter-kit";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { postgresOnly } from "../phone-calls/phone-call.test-support.js";
import { LiveConversation } from "../providers/voice/openai/live-conversation.js";
import { LIVE_VOICE_DELEGATION_REPLIES } from "./live-voice.prompt.js";
import { liveCallFixture } from "./secondfire-call-order.test-support.js";

const { resultFor } = LIVE_VOICE_DELEGATION_REPLIES;
const ASKED = "Quanto fa due più due?";
const SLOW = { timeout: 15_000 };
/** 300 ms of a voice: a player gets the start of a speech once it is this long. */
const VOICE = Buffer.from(
  Int16Array.from({ length: 7_200 }, (_, i) => 8_000 * Math.sin(i / 5)).buffer,
);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const calls = liveCallFixture();
type Call = Awaited<ReturnType<typeof connect>>;

/** A model that does as told: it reads a result unless it may say nothing about it. */
async function obeys({ live }: Call, told: string, line: string, at: number) {
  if (told.includes("say nothing")) return;
  live.readResult(at);
  live.said(line, at);
  live.play(VOICE);
  await pause(1_500);
}

/**
 * A call with the parts that decide it: GPT Live's conversation, the bridge, the bot's runs and
 * the device with its player. Only the service that makes the words and the sound is invented.
 */
async function connect(app: "new" | "older" | "oldest" = "new") {
  let live!: LiveConversation;
  const results: { callId: string; text: string }[] = [];
  const call = await calls.connect({
    app,
    openVoice: async (request) => {
      live = new LiveConversation(request.onEvent, { onCaption: request.onCaption });
      return {
        delegates: true,
        appendAudio: (payload: string) => {
          live.callerAudio(Buffer.from(payload, "base64"));
          return true;
        },
        instruct: () => {},
        toolResult: (callId: string, text: string, speak: boolean) => {
          if (speak) results.push({ callId, text });
        },
        close: async () => live.ended(undefined),
      } satisfies RealtimeVoiceSession;
    },
  });
  return {
    ...call,
    live,
    /** What the model is told of the last result. */
    told: async (count = 1) => {
      await vi.waitFor(() => expect(results).toHaveLength(count), SLOW);
      return results.at(-1)!.text;
    },
    playedAll: () =>
      vi.waitFor(() => expect(call.device.chunks).toBe(call.device.played.size || 1), SLOW),
  };
}

const postgres = postgresOnly ? describe : describe.skip;
// No result is optional. That the model spoke, and was heard, proves neither that it said this
// answer nor that it can stay silent without opening the voice to a guess about another request.
postgres("a result the caller may have heard already (PostgreSQL)", () => {
  afterEach(() => calls.endCalls());
  afterAll(() => calls.close());

  it("is read although the reply was heard before the caller's words were transcribed", async () => {
    const { live, answer, told, playedAll } = await connect();
    live.heard(ASKED, 100);
    live.said("Quattro.", 1_100);
    live.play(VOICE);
    live.delegated("sum");
    await playedAll();
    await answer("Quattro.");
    expect(await told()).toBe(resultFor(ASKED, "Quattro."));
  });

  it("is read although the last of the caller's words come after the reply began", async () => {
    const { live, answer, told, playedAll } = await connect();
    live.heard("Quanto fa due", 100);
    live.said("Quattro.", 1_100);
    live.play(VOICE);
    live.heard(" più due?", 900);
    live.delegated("sum");
    await playedAll();
    await answer("Quattro.");
    expect(await told()).toBe(resultFor(ASKED, "Quattro."));
  });

  it("is read in full when the model's words were held back", async () => {
    const { live, answer, told, device } = await connect();
    live.heard(ASKED, 100);
    live.delegated("sum");
    await pause(400);
    live.said("Quattro.", 1_100);
    live.play(VOICE);
    await answer("Quattro.");
    expect(await told()).toBe(resultFor(ASKED, "Quattro."));
    expect(device.chunks).toBe(0);
  });

  it("is read in full when the caller talked over the reply", async () => {
    const { live, answer, told, device } = await connect();
    live.heard(ASKED, 100);
    live.said("Quattro, perché", 1_100);
    live.play(VOICE);
    live.delegated("sum");
    await vi.waitFor(() => expect(device.chunks).toBe(1), SLOW);
    live.callerAudio(VOICE);
    await answer("Quattro.");
    expect(await told()).toBe(resultFor(ASKED, "Quattro."));
  });

  it("is read when a helper brings it late, after the answer to a later question", async () => {
    const { live, answer, answerThroughHelper, told, playedAll } = await connect();
    live.heard(ASKED, 100);
    live.said("Quattro.", 1_100);
    live.play(VOICE);
    live.delegated("sum");
    await playedAll();
    const helperReturns = await answerThroughHelper("Controllo.");
    expect(await told()).toBe("Controllo.");
    live.readResult(3_000);
    live.said("Controllo.", 3_000);
    live.play(VOICE);
    await pause(1_500);

    live.heard("E gli ordini?", 9_000);
    live.delegated("orders");
    await pause(400);
    live.said("Nessun ordine.", 10_000);
    live.play(VOICE);
    await pause(1_500);
    await answer("Tre ordini.");
    expect(await told(2)).toBe(resultFor("E gli ordini?", "Tre ordini."));
    live.readResult(14_000);
    live.said("Tre ordini.", 14_000);
    live.play(VOICE);
    await pause(1_500);

    await helperReturns("Quattro.");
    expect(await told(3)).toBe(resultFor(ASKED, "Quattro."));
  });

  it.each(["older", "oldest"] as const)(
    "is read in full for an %s app, which cannot say what it played",
    async (app) => {
      const { live, answer, told } = await connect(app);
      live.heard(ASKED, 100);
      live.said("Quattro.", 1_100);
      live.play(VOICE);
      live.delegated("sum");
      await pause(800);
      await answer("Quattro.");
      expect(await told()).toBe(resultFor(ASKED, "Quattro."));
    },
  );

  it("keeps a guess about a second request out after a first answer the caller heard", async () => {
    const call = await connect();
    const { live, answer, told, playedAll, device } = call;
    live.heard(ASKED, 100);
    live.said("Quattro.", 1_100);
    live.play(VOICE);
    live.delegated("sum");
    await playedAll();
    await pause(1_500);
    // The first result waits while the caller speaks, so both requests are open when it comes.
    live.heard("E gli", 9_000);
    await answer("Quattro.");
    live.heard(" ordini?", 9_200);
    live.delegated("orders");
    await obeys(call, await told(), "Quattro.", 14_000);
    const heard = device.chunks;
    live.said("Nessun ordine.", 18_000);
    live.play(VOICE);
    await pause(1_500);
    expect(device.chunks).toBe(heard);

    await answer("Tre ordini.");
    expect(await told(2)).toBe(resultFor("E gli ordini?", "Tre ordini."));
  });

  it("reads both answers to one sentence when the model had said only the first", async () => {
    const call = await connect();
    const { live, answer, told, playedAll, device } = call;
    const both = "Quanto fa due più due e quanti ordini ci sono?";
    live.heard(both, 100);
    live.said("Quattro.", 1_100);
    live.play(VOICE);
    live.delegated("both");
    await playedAll();
    await pause(1_500);
    await answer("Quattro. Tre ordini.");
    await obeys(call, await told(), "Quattro. Tre ordini.", 5_000);
    await vi.waitFor(() => expect(device.chunks).toBe(2), SLOW);
  });
});
