import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { phoneCallFixture, postgresOnly } from "./phone-call.test-support.js";
import { PhoneCallAgents } from "./secondfire-phone-agents.js";
import {
  elevenPhoneSimulator,
  INTRODUCTION,
  QUESTION,
  soon,
} from "./secondfire-phone-agents.test-support.js";
import { PHONE_APOLOGY } from "./secondfire-phone-opening.prompt.js";

type Sim = ReturnType<typeof elevenPhoneSimulator>;

describe.runIf(postgresOnly)("a call nobody can use any more", { timeout: 40_000 }, () => {
  const db = phoneCallFixture();
  let sim: Sim;
  beforeEach(() => {
    sim = elevenPhoneSimulator(db);
  });
  afterEach(() => sim.close());
  afterAll(() => db.close());

  /** The call and its card are closed, nothing was dialed again and no agent is left. */
  async function closed(
    call: Awaited<ReturnType<Sim["answered"]>>,
    run: Awaited<ReturnType<Sim["owner"]>>,
    outcome: string,
  ) {
    await vi.waitFor(async () => expect((await db.row(call.callId)).status).toBe("ended"), soon);
    await vi.waitFor(() => expect(sim.eleven.agents.size).toBe(0), soon);
    expect(await db.card(run, call.callId)).toMatchObject({
      status: "ended",
      outcome: expect.stringContaining(outcome),
    });
    expect(sim.telephony.calls.get(call.externalId)).toMatchObject({ redirects: [] });
    await vi.waitFor(() => expect(sim.waiting(call.callId)).toEqual([]), soon);
    const made = sim.eleven.requests.filter(({ path }) => path === "/convai/agents/create");
    expect(made).toHaveLength(1);
  }
  const said = (call: { externalId: string }) => sim.telephony.calls.get(call.externalId)!.said;
  const introduced = (call: Awaited<ReturnType<Sim["answered"]>>) =>
    vi.waitFor(() => expect(call.line.heard).toBe(INTRODUCTION + QUESTION), soon);

  it("closes by itself when the connection to ElevenLabs drops", async () => {
    const run = await sim.owner();
    const call = await sim.answered(run);
    await introduced(call);
    sim.eleven.conversation.socket.close(1011, "error");
    await closed(call, run, "Il collegamento con la voce è caduto");
    // The person on the line is not left with silence.
    expect(said(call)).toBe(PHONE_APOLOGY.it);
  });

  const away = () => Promise.reject(new Error("The database is away"));
  it.each<[string, () => { mockRestore: () => void }]>([
    [
      "who reads the reason",
      () => vi.spyOn(PhoneCallAgents.prototype, "reader").mockImplementation(away),
    ],
    ["the end of the call", () => vi.spyOn(sim.calls, "requestHangup").mockImplementation(away)],
  ])("leaves no line without a voice when %s cannot be read or kept", async (_, fail) => {
    const run = await sim.owner();
    const call = await sim.answered(run);
    await introduced(call);
    const broken = fail();
    sim.eleven.conversation.socket.close(1011, "error");
    await vi.waitFor(async () => expect((await db.row(call.callId)).status).toBe("ended"), soon);
    broken.mockRestore();
    expect(sim.telephony.calls.get(call.externalId)).toMatchObject({
      status: "completed",
      said: PHONE_APOLOGY.it,
      redirects: [],
    });
    expect(await db.card(run, call.callId)).toMatchObject({
      status: "ended",
      outcome: expect.stringContaining("Il collegamento con la voce è caduto"),
    });
  });

  it("closes an answered call when nothing it was prepared with can be read", async () => {
    const placed = await sim.place(await sim.owner());
    if (!("ok" in placed)) throw new Error(placed.error);
    const { externalId } = await db.row(placed.callId);
    vi.spyOn(sim.secrets, "load").mockImplementation(away);
    const reader = vi.spyOn(PhoneCallAgents.prototype, "reader").mockImplementation(away);
    sim.connect(sim.bridge(), externalId!);
    await vi.waitFor(async () => expect((await db.row(placed.callId)).status).toBe("ended"), soon);
    reader.mockRestore();
    expect(sim.telephony.calls.get(externalId!)).toMatchObject({
      status: "completed",
      said: PHONE_APOLOGY.it,
    });
  });

  it("closes with a sentence and a reason when the voice refuses to open", async () => {
    const run = await sim.owner();
    const placed = await sim.place(run);
    if (!("ok" in placed)) throw new Error(placed.error);
    const { externalId } = await db.row(placed.callId);
    // The agent is withdrawn after the phone began to ring.
    sim.eleven.agents.clear();
    sim.connect(sim.bridge(), externalId!);
    await vi.waitFor(async () => expect((await db.row(placed.callId)).status).toBe("ended"), soon);
    expect(said({ externalId: externalId! })).toBe(PHONE_APOLOGY.it);
    expect(await db.row(placed.callId)).toMatchObject({
      endReason: "failed",
      outcome: expect.stringContaining("la voce non si è aperta"),
    });
  });

  it("closes when the voice stops answering", async () => {
    const run = await sim.owner();
    const call = await sim.answered(run, { exitTimes: { mute: 1_500 } });
    await introduced(call);
    await call.line.say("Mi sente?");
    await closed(call, run, "La voce non rispondeva più");
    expect(said(call)).toBe(PHONE_APOLOGY.it);
  });

  it("closes in silence when nobody is there, as on voicemail", async () => {
    const run = await sim.owner();
    const call = await sim.answered(run, { exitTimes: { silence: 2_000 } });
    await introduced(call);
    await closed(call, run, "Forse era una segreteria");
    expect(said(call)).toBeUndefined();
  });

  it("waits longer when it was asked to, then closes a hold that stays silent", async () => {
    sim.eleven.model = (heard) => (heard === "Resti in linea." ? [{ tool: "wait_on_hold" }] : []);
    const run = await sim.owner();
    const call = await sim.answered(run, { exitTimes: { silence: 3_000, waiting: 7_000 } });
    await introduced(call);
    await call.line.say("Resti in linea.");
    await vi.waitFor(async () => expect((await db.row(call.callId)).status).toBe("on_hold"), soon);
    const held = performance.now();
    await closed(call, run, "La linea in attesa è rimasta muta");
    expect(performance.now() - held).toBeGreaterThan(4_000);
  });
});
