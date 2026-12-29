import { RetryJobLaterError } from "@secondfire/adapter-kit";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CALLER_NAME, phoneCallFixture, postgresOnly } from "./phone-call.test-support.js";
import { CALLBACK_INPUT, elevenPhoneSimulator } from "./secondfire-phone-agents.test-support.js";

const INTRO = `Salve, sono un assistente di intelligenza artificiale e chiamo per conto di ${CALLER_NAME}. La chiamata viene trascritta. Ha un momento?`;
const soon = { timeout: 15_000, interval: 25 };

describe.runIf(postgresOnly)("ElevenLabs on the phone emulator", { timeout: 40_000 }, () => {
  const db = phoneCallFixture();
  let sim: ReturnType<typeof elevenPhoneSimulator>;
  beforeEach(() => {
    sim = elevenPhoneSimulator(db);
  });
  afterEach(() => sim.close());
  afterAll(() => db.close());

  const gone = () => vi.waitFor(() => expect(sim.eleven.agents.size).toBe(0), soon);

  it("holds a whole call in Italian, from the introduction to the report", async () => {
    const { eleven, calls } = sim;
    eleven.model = (heard) => {
      if (heard === "Sì, mi dica.")
        return [
          { say: `La chiamo per il preventivo delle tre scrivanie. ${"Le spiego. ".repeat(12)}` },
        ];
      if (heard === "No, aspetti, qual è il codice?")
        return [{ tool: "ask_user", args: { question: "Posso dire il codice?" } }];
      if (heard.startsWith("tool:ask_user")) return [{ say: "Un attimo, chiedo." }];
      if (heard.includes("Puoi dirlo"))
        return [{ say: "Il codice è zero zero sette quattro nove." }];
      if (heard === "Grazie, arrivederci.")
        return [
          { say: "Grazie a lei, arrivederci." },
          { tool: "end_call", args: { outcome: "Preventivo confermato." } },
        ];
      return [];
    };
    const run = await sim.owner();
    const call = await sim.answered(run);
    // Whoever answers speaks first. It must not cut the introduction off.
    void call.line.say("Pronto?");
    await vi.waitFor(async () => expect(await call.said()).toContain(`agent: ${INTRO}`), soon);
    expect(call.line.sounds).toHaveLength(1);

    await call.line.say("Sì, mi dica.");
    await vi.waitFor(() => expect(call.line.sounds).toHaveLength(2), soon);
    await call.line.say("No, aspetti, qual è il codice?");
    expect(call.line.sounds[1]).toMatchObject({ cleared: true });
    await vi.waitFor(
      async () =>
        expect(await db.card(run, call.callId)).toMatchObject({
          question: "Posso dire il codice?",
        }),
      soon,
    );
    await vi.waitFor(
      async () => expect(await call.said()).toContain("agent: Un attimo, chiedo."),
      soon,
    );
    await calls.say(run, call.callId, "Puoi dirlo");
    await vi.waitFor(
      async () =>
        expect(await call.said()).toContain("agent: Il codice è zero zero sette quattro nove."),
      soon,
    );
    await call.line.say("Grazie, arrivederci.");
    await vi.waitFor(async () => expect((await db.row(call.callId)).status).toBe("ended"), soon);

    // The reply that was cut off is reported as interrupted, not as said.
    expect(await call.said()).toEqual([
      "party: Pronto?",
      `agent: ${INTRO}`,
      "party: Sì, mi dica.",
      "party: No, aspetti, qual è il codice?",
      "agent: Un attimo, chiedo.",
      "user: Puoi dirlo",
      "agent: Il codice è zero zero sette quattro nove.",
      "party: Grazie, arrivederci.",
      "agent: Grazie a lei, arrivederci.",
    ]);
    expect(await db.card(run, call.callId)).toMatchObject({
      status: "ended",
      outcome: "Preventivo confermato.",
    });
    const prompt = eleven.conversation.opening!.conversation_config_override.agent.prompt.prompt;
    expect(prompt).toContain(CALLBACK_INPUT.goal);
    expect(prompt).toContain("Codice pratica: 00749");
    await gone();
  });

  it("presses menu keys and stays silent on hold until a person answers", async () => {
    sim.eleven.model = (heard) => {
      if (heard === "Per gli uffici prema due.")
        return [{ tool: "press_keys", args: { digits: "2" } }];
      if (heard.startsWith("tool:press_keys")) return [{ say: "Ho premuto due." }];
      if (heard === "Resti in linea.") return [{ tool: "wait_on_hold" }];
      if (heard.startsWith("tool:wait_on_hold")) return [{ say: "Resto in attesa." }];
      if (heard === "Uffici, dica.") return [{ tool: "person_answered" }];
      if (heard.startsWith("tool:person_answered")) return [{ say: "Buongiorno." }];
      return [];
    };
    const call = await sim.answered(await sim.owner());
    await vi.waitFor(async () => expect(await call.said()).toHaveLength(1), soon);
    await call.line.say("Per gli uffici prema due.");
    await vi.waitFor(() => expect(call.line.keys).toEqual(["2"]), soon);
    await call.line.say("Resti in linea.");
    await vi.waitFor(async () => expect((await db.row(call.callId)).status).toBe("on_hold"), soon);
    await call.line.say("Uffici, dica.");
    await vi.waitFor(async () => expect(await call.said()).toContain("agent: Buongiorno."), soon);
    expect(call.line.sounds).toHaveLength(2);
    expect(await call.said()).toEqual([
      `agent: ${INTRO}`,
      "party: Per gli uffici prema due.",
      "party: Resti in linea.",
      "agent: Buongiorno.",
    ]);
  });

  it("removes the agent when the line drops", async () => {
    const call = await sim.answered(await sim.owner());
    await vi.waitFor(() => expect(call.line.playing).toBe(true), soon);
    call.line.drop();
    await call.completed();
    await gone();
  });

  it("ends the call and removes the agent when ElevenLabs fails", async () => {
    const call = await sim.answered(await sim.owner());
    await vi.waitFor(() => expect(call.line.playing).toBe(true), soon);
    sim.eleven.conversation.socket.close(1011, "error");
    await vi.waitFor(() => expect(call.line.readyState).toBe(3), soon);
    await call.completed();
    await gone();
  });

  it("removes the agent when nobody answers", async () => {
    const placed = await sim.place(await sim.owner());
    const { externalId } = await db.row("callId" in placed ? placed.callId : "");
    expect(sim.eleven.agents.size).toBe(1);
    await sim.calls.observe({ externalId: externalId!, status: "no_answer" });
    await gone();
  });

  it("keeps its agent and does not introduce itself again when the server restarts", async () => {
    const { eleven } = sim;
    eleven.model = (heard) => (heard === "Ci sente ancora?" ? [{ say: "Sì, la sento." }] : []);
    const call = await sim.answered(await sim.owner());
    await vi.waitFor(async () => expect(await call.said()).toHaveLength(1), soon);
    await call.process.drain();
    const line = sim.connect(sim.bridge(), call.externalId);
    await vi.waitFor(() => expect(eleven.conversations).toHaveLength(2), soon);
    await vi.waitFor(() => expect(eleven.conversation.opening).toBeDefined(), soon);
    const { agent } = eleven.conversation.opening!.conversation_config_override;
    expect(agent.first_message).toBe("");
    expect(agent.prompt.prompt).toContain(INTRO);
    await line.say("Ci sente ancora?");
    await vi.waitFor(async () => expect(await call.said()).toContain("agent: Sì, la sento."), soon);
    expect(eleven.requests.filter(({ path }) => path === "/convai/agents/create")).toHaveLength(1);
    await call.completed();
    line.stop();
    await gone();
  });

  it("finds and removes the agent later when the server stopped before doing it", async () => {
    const { eleven } = sim;
    const call = await sim.answered(await sim.owner());
    await vi.waitFor(() => expect(call.line.playing).toBe(true), soon);
    await expect(sim.sweep(call.callId)).rejects.toBeInstanceOf(RetryJobLaterError);
    expect(eleven.agents.size).toBe(1);
    // The account refuses at first, so the end of the call leaves the agent behind.
    eleven.deleteStatus = 500;
    call.line.drop();
    await call.completed();
    await vi.waitFor(
      () => expect(eleven.requests.some(({ method }) => method === "DELETE")).toBe(true),
      soon,
    );
    await call.process.drain();
    await expect(sim.sweep(call.callId)).rejects.toThrow("could not be removed");
    eleven.deleteStatus = 200;
    // A list that does not show the agent yet must not hide it.
    eleven.listLags = true;
    await sim.sweep(call.callId);
    expect(eleven.agents.size).toBe(0);
  });

  it.each(["refused", "ignored"] as const)(
    "does not dial when zero retention is %s, and says why",
    async (retention) => {
      sim.eleven.retention = retention;
      const run = await sim.owner();
      const dialed = sim.telephony.calls.size;
      await expect(sim.place(run)).resolves.toEqual({
        error: expect.stringMatching(/conservazione zero dei dati.*La chiamata non è partita/),
      });
      expect(sim.telephony.calls.size).toBe(dialed);
      expect(await sim.calls.needsLine(run.userId)).toBe(true);
      expect(sim.eleven.agents.size).toBe(0);
    },
  );

  it.each([
    [{}, "voice_first"],
    [{ settings: "voice_second" }, "voice_second"],
    [{ settings: "voice_second", bot: "voice_third" }, "voice_third"],
    [{ settings: "voice_second", bot: "another-providers-voice" }, "voice_second"],
  ])("speaks with the voice chosen in %o", async (voices, expected) => {
    await sim.place(await sim.owner(voices));
    const [agent] = [...sim.eleven.agents.values()];
    expect(agent!.conversation_config.tts.voice_id).toBe(expected);
  });

  it("does not dial with a chosen voice the account no longer has", async () => {
    await expect(sim.place(await sim.owner({ settings: "voice_gone" }))).resolves.toEqual({
      error: expect.stringContaining("La voce scelta non è disponibile"),
    });
    expect(sim.eleven.agents.size).toBe(0);
  });

  it("stays in the app only until the installation allows it on the phone", async () => {
    vi.stubEnv("SECONDFIRE_PHONE_AGENT_VOICES", "");
    await expect(sim.place(await sim.owner())).resolves.toEqual({
      error: expect.stringContaining("funziona solo nell’app"),
    });
    expect(sim.eleven.requests).toEqual([]);
  });
});
