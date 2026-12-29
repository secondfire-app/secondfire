import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { phoneCallFixture, postgresOnly } from "./phone-call.test-support.js";
import {
  CALLBACK_INPUT,
  elevenPhoneSimulator,
  INTRODUCTION,
  soon,
} from "./secondfire-phone-agents.test-support.js";

const PROMISE = "Le prometto una visita domani.";

describe.runIf(postgresOnly)("what someone hears first", { timeout: 40_000 }, () => {
  const db = phoneCallFixture();
  let sim: ReturnType<typeof elevenPhoneSimulator>;
  beforeEach(() => {
    sim = elevenPhoneSimulator(db);
  });
  afterEach(() => sim.close());
  afterAll(() => db.close());

  it.each([{ correction: true }, { correction: false }])(
    "is both notices in full before any promise, after an interruption with %o",
    async ({ correction }) => {
      const { eleven } = sim;
      eleven.cutsIntroductions = [{ afterMs: 400, correction }];
      eleven.model = (heard) => (heard.includes("Aspetti") ? [{ say: PROMISE }] : []);
      const call = await sim.answered(await sim.owner());
      await call.line.say("Aspetti!");
      await vi.waitFor(() => expect(call.line.heard).toContain(PROMISE), soon);
      // The first attempt breaks off. What follows it is the whole introduction, then the promise.
      const [cut, after] = call.line.heard.split(INTRODUCTION);
      expect(cut).toContain("Salve");
      expect(INTRODUCTION.startsWith(cut!)).toBe(true);
      expect(cut).not.toContain("trascritta");
      expect(after).toBe(PROMISE);
      await vi.waitFor(async () => expect(await call.said()).toContain(`agent: ${PROMISE}`), soon);
      expect(await call.said()).toEqual([
        "party: Aspetti!",
        `agent: ${INTRODUCTION}`,
        `agent: ${PROMISE}`,
      ]);
    },
  );

  it("is both notices again when another server takes over before they were played", async () => {
    const { eleven } = sim;
    eleven.model = (heard) => (heard.includes("Pronto") ? [{ say: PROMISE }] : []);
    const call = await sim.answered(await sim.owner());
    void call.line.say("Pronto?");
    await vi.waitFor(async () => expect(await call.said()).toEqual(["party: Pronto?"]), soon);
    await call.process.drain();
    expect(call.line.heard).not.toContain(INTRODUCTION);
    const line = sim.connect(sim.bridge(), call.externalId);
    await vi.waitFor(() => expect(line.heard).toBe(INTRODUCTION + PROMISE), soon);
    expect(eleven.agents.size).toBe(1);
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
