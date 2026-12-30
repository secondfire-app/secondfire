import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Fault } from "../providers/voice/elevenlabs/secondfire-phone.test-support.js";
import { phoneCallFixture, postgresOnly } from "./phone-call.test-support.js";
import { PhoneCallAgents } from "./secondfire-phone-agents.js";
import {
  CALLBACK_INPUT,
  elevenPhoneSimulator,
  INTRODUCTION,
  QUESTION,
  soon,
} from "./secondfire-phone-agents.test-support.js";
import type { PhoneLine } from "./secondfire-phone-line.test-support.js";

const PROMISE = "Le prometto una visita domani.";

describe.runIf(postgresOnly)("what someone hears first", { timeout: 40_000 }, () => {
  const db = phoneCallFixture();
  let sim: ReturnType<typeof elevenPhoneSimulator>;
  beforeEach(() => {
    sim = elevenPhoneSimulator(db);
  });
  afterEach(() => sim.close());
  afterAll(() => db.close());

  /** Whatever happened, nobody hears a promise before the whole introduction. */
  function promised(line: PhoneLine) {
    const [before] = line.heard.split(PROMISE);
    if (line.heard.includes(PROMISE)) expect(before).toContain(INTRODUCTION);
  }

  it.each<[string, Fault | undefined, PhoneLine["echoes"]]>([
    ["the service cut it off", { cut: 400, correction: true }, "played"],
    ["the service cut it off without a word", { cut: 400, correction: false }, "played"],
    ["the service said something else", { says: PROMISE.slice(3) }, "played"],
    ["the rest of its sound was another turn", { otherTurn: 400 }, "played"],
    ["its sound stopped halfway", { stops: 400 }, "played"],
    ["its sound was never declared complete", "undeclared", "played"],
    ["the line did not confirm one that ended with its turn", "unmarked", "never"],
    ["the line did not confirm it", undefined, "never"],
    ["the line confirmed it on arrival", undefined, "early"],
    ["another stream confirmed it", undefined, "other_stream"],
  ])("is both notices in full before any promise when %s", async (_, fault, echoes) => {
    const { eleven } = sim;
    eleven.faults = [fault];
    eleven.model = (heard) => (heard.includes("Aspetti") ? [{ say: PROMISE }] : []);
    const call = await sim.answered(await sim.owner());
    call.line.echoes = echoes;
    await call.line.say("Aspetti!");
    await vi.waitFor(() => expect(eleven.conversations).toHaveLength(2), soon);
    expect(call.line.heard).not.toContain(PROMISE);
    expect((await call.said()).filter((line) => line.startsWith("agent"))).toEqual([]);
    call.line.echoes = "played";
    await vi.waitFor(async () => expect(await call.said()).toContain(`agent: ${PROMISE}`), soon);
    promised(call.line);
    expect(await call.said()).toEqual([
      "party: Aspetti!",
      `agent: ${INTRODUCTION}`,
      `agent: ${PROMISE}`,
    ]);
  });

  it("is confirmed without a word in the transcript when the service gave none", async () => {
    const { eleven } = sim;
    eleven.words = "never";
    const call = await sim.answered(await sim.owner());
    await vi.waitFor(() => expect(call.line.heard).toBe(INTRODUCTION + QUESTION), soon);
    expect(await call.said()).toEqual([]);
  });

  it("is said again when the database could not keep that it was heard", async () => {
    const { eleven } = sim;
    eleven.model = (heard) => (heard.includes("Pronto") ? [{ say: PROMISE }] : []);
    const keep = vi
      .spyOn(PhoneCallAgents.prototype, "listener")
      .mockRejectedValueOnce(new Error("away"))
      .mockRejectedValueOnce(new Error("away"))
      .mockRejectedValueOnce(new Error("away"));
    const call = await sim.answered(await sim.owner());
    void call.line.say("Pronto?");
    await vi.waitFor(() => expect(call.line.heard).toContain(PROMISE), soon);
    keep.mockRestore();
    expect(call.line.heard).toBe(INTRODUCTION + INTRODUCTION + PROMISE);
  });

  it("is said again by another server, whenever the first one stops before it was confirmed", async () => {
    const { eleven } = sim;
    eleven.model = (heard) => (heard.includes("Pronto") ? [{ say: PROMISE }] : []);
    const run = await sim.owner();
    const whole = INTRODUCTION.length;
    // After the first sound, halfway, and with only the confirmation missing.
    for (const letters of [1, whole / 2, whole - 1]) {
      const call = await sim.answered(run);
      void call.line.say("Pronto?");
      await vi.waitFor(() => expect(call.line.heard.length).toBeGreaterThanOrEqual(letters), soon);
      if (letters === whole - 1) call.line.echoes = "never";
      await call.process.drain();
      expect(call.line.heard).not.toContain(PROMISE);
      const line = sim.connect(sim.bridge(), call.externalId);
      await vi.waitFor(() => expect(line.heard).toContain(PROMISE), soon);
      promised(line);
      line.stop();
      line.close();
      await call.completed();
    }
  });

  it("is said again to whoever the keys lead to, on another server too", async () => {
    const { eleven } = sim;
    eleven.model = (heard) => {
      if (heard === "Prema due.") return [{ tool: "press_keys", args: { digits: "2" } }];
      return heard.includes("Ufficio") ? [{ say: PROMISE }] : [];
    };
    const call = await sim.answered(await sim.owner());
    await vi.waitFor(() => expect(call.line.heard).toBe(INTRODUCTION + QUESTION), soon);
    await call.line.say("Prema due.");
    await vi.waitFor(() => expect(call.line.keys).toEqual(["2"]), soon);
    await call.process.drain();
    const line = sim.connect(sim.bridge(), call.externalId);
    void line.say("Ufficio, dica.");
    await vi.waitFor(() => expect(line.heard).toContain(PROMISE), soon);
    promised(line);
  });

  /** The model proposes something to whoever speaks, and never says that the listener changed. */
  const unaware = (heard: string) =>
    /passo|collega|dica|Pronto/.test(heard) ? [{ say: PROMISE }] : [];

  it.each([
    [["Le passo il collega.", "Ufficio, dica."]],
    [["Le passo il collega.", "Sì, buongiorno a lei."]],
    [["Pronto?"]],
  ])("is said to whoever is put on the line without a word from the model: %s", async (lines) => {
    const { eleven } = sim;
    const call = await sim.answered(await sim.owner());
    await vi.waitFor(() => expect(call.line.heard).toBe(INTRODUCTION + QUESTION), soon);
    eleven.model = unaware;
    for (const [index, text] of lines.entries()) {
      await call.line.say(text);
      await vi.waitFor(async () => expect(await call.said()).toContain(`party: ${text}`), soon);
      if (index < lines.length - 1) {
        // Long enough for the reply the service had ready.
        await new Promise((resolve) => setTimeout(resolve, 1_000));
        expect(call.line.heard).toBe(INTRODUCTION + QUESTION);
      }
    }
    await vi.waitFor(
      () => expect(call.line.heard.length).toBeGreaterThan(2 * INTRODUCTION.length + 20),
      soon,
    );
    expect(call.line.heard.slice((INTRODUCTION + QUESTION).length)).toMatch(
      new RegExp(`^${INTRODUCTION}`),
    );
  });

  it("is still due on another server while somebody is being fetched", async () => {
    const { eleven } = sim;
    const call = await sim.answered(await sim.owner());
    await vi.waitFor(() => expect(call.line.heard).toBe(INTRODUCTION + QUESTION), soon);
    eleven.model = unaware;
    await call.line.say("Attenda, le passo il collega.");
    await vi.waitFor(
      async () => expect(await call.said()).toContain("party: Attenda, le passo il collega."),
      soon,
    );
    await call.process.drain();
    const line = sim.connect(sim.bridge(), call.externalId);
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect(line.heard).toBe("");
    await line.say("Sì, dica pure.");
    await vi.waitFor(() => expect(line.heard).toContain(PROMISE), soon);
    promised(line);
  });

  it("does not press a key while it cannot be kept that somebody else may listen", async () => {
    const { eleven } = sim;
    eleven.model = (heard) =>
      heard === "Prema due." ? [{ tool: "press_keys", args: { digits: "2" } }] : [];
    const call = await sim.answered(await sim.owner());
    await vi.waitFor(() => expect(call.line.heard).toBe(INTRODUCTION + QUESTION), soon);
    const keep = vi
      .spyOn(PhoneCallAgents.prototype, "listener")
      .mockRejectedValue(new Error("away"));
    await call.line.say("Prema due.");
    await vi.waitFor(() => expect(keep).toHaveBeenCalled(), soon);
    await vi.waitFor(
      () =>
        expect(eleven.conversation.frames).toContainEqual(
          expect.objectContaining({ type: "client_tool_result" }),
        ),
      soon,
    );
    keep.mockRestore();
    expect(call.line.keys).toEqual([]);
  });

  it("is nothing more once they hang up during it", async () => {
    const { eleven } = sim;
    const call = await sim.answered(await sim.owner());
    await vi.waitFor(() => expect(call.line.heard.length).toBeGreaterThan(10), soon);
    call.line.stop();
    call.line.close();
    await call.completed();
    await vi.waitFor(() => expect(eleven.agents.size).toBe(0), soon);
    expect(eleven.conversations).toHaveLength(1);
    expect(sim.telephony.calls.get(call.externalId)!.redirects).toEqual([]);
  });

  it("never drowns out a refusal said while the voice was still opening", async () => {
    const { eleven } = sim;
    eleven.delays.open = 850;
    eleven.model = (heard) => (heard.includes("Non chiamate") ? [{ tool: "stop_callbacks" }] : []);
    const run = await sim.owner();
    const call = await sim.answered(run);
    await call.line.say("Non chiamate più.", 400);
    expect(call.line.sounds).toEqual([]);
    await vi.waitFor(
      async () => expect(await call.said()).toContain("party: Non chiamate più."),
      soon,
    );
    call.line.stop();
    call.line.close();
    await call.completed();
    await vi.waitFor(async () => expect((await db.row(call.callId)).status).toBe("ended"), soon);
    await call.process.drain();
    await expect(sim.place(run)).resolves.toEqual({ error: expect.stringContaining("blocked") });
  });

  it("does not exist in other languages, so nobody is called", async () => {
    const run = await sim.owner();
    const dialed = sim.telephony.calls.size;
    await expect(sim.place(run, { ...CALLBACK_INPUT, language: "français" })).resolves.toEqual({
      error: expect.stringContaining("solo in italiano o in inglese"),
    });
    expect(sim.telephony.calls.size).toBe(dialed);
    expect(await sim.calls.needsLine(run.userId)).toBe(true);
    expect(sim.eleven.requests).toEqual([]);
  });
});
