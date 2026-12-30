import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { phoneCallFixture, postgresOnly } from "./phone-call.test-support.js";
import {
  CALLBACK_INPUT,
  elevenPhoneSimulator,
  INTRODUCTION as INTRO,
  QUESTION,
  soon,
} from "./secondfire-phone-agents.test-support.js";

describe.runIf(postgresOnly)("ElevenLabs on the phone emulator", { timeout: 40_000 }, () => {
  const db = phoneCallFixture();
  let sim: ReturnType<typeof elevenPhoneSimulator>;
  beforeEach(() => {
    sim = elevenPhoneSimulator(db);
  });
  afterEach(() => sim.close());
  afterAll(() => db.close());

  /** Nobody is dialed, no line is bought and nothing is left in the account. */
  async function refuses(run: Awaited<ReturnType<typeof sim.owner>>, why: string) {
    const dialed = sim.telephony.calls.size;
    await expect(sim.place(run)).resolves.toEqual({ error: expect.stringContaining(why) });
    expect(sim.telephony.calls.size).toBe(dialed);
    expect(await sim.calls.needsLine(run.userId)).toBe(true);
    expect(sim.eleven.agents.size).toBe(0);
  }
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
    expect(call.line.heard).toBe(INTRO);
    expect(call.line.sounds).toHaveLength(1);
    await vi.waitFor(async () => expect(await call.said()).toContain(`agent: ${QUESTION}`), soon);

    await call.line.say("Sì, mi dica.");
    await vi.waitFor(() => expect(call.line.sounds).toHaveLength(3), soon);
    await call.line.say("No, aspetti, qual è il codice?");
    expect(call.line.sounds[2]).toMatchObject({ cleared: true });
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
      `agent: ${QUESTION}`,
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

  it("introduces itself again to the person the menu and the hold lead to", async () => {
    sim.eleven.model = (heard) => {
      if (heard === "Per gli uffici prema due.")
        return [{ tool: "press_keys", args: { digits: "2" } }];
      if (heard.startsWith("tool:press_keys")) return [{ say: "Ho premuto due." }];
      if (heard === "Resti in linea.") return [{ tool: "wait_on_hold" }];
      if (heard.startsWith("tool:wait_on_hold")) return [{ say: "Resto in attesa." }];
      if (heard === "Uffici, dica.") return [{ tool: "person_answered" }];
      if (heard === "Sì, dica pure.") return [{ say: "Le propongo martedì." }];
      return [];
    };
    const call = await sim.answered(await sim.owner());
    await vi.waitFor(async () => expect(await call.said()).toHaveLength(2), soon);
    await call.line.say("Per gli uffici prema due.");
    await vi.waitFor(() => expect(call.line.keys).toEqual(["2"]), soon);
    await call.line.say("Resti in linea.");
    await vi.waitFor(async () => expect((await db.row(call.callId)).status).toBe("on_hold"), soon);
    await call.line.say("Uffici, dica.");
    await vi.waitFor(async () => expect(await call.said()).toHaveLength(6), soon);
    await call.line.say("Sì, dica pure.");
    await vi.waitFor(async () => expect(await call.said()).toHaveLength(8), soon);
    expect(await call.said()).toEqual([
      `agent: ${INTRO}`,
      `agent: ${QUESTION}`,
      "party: Per gli uffici prema due.",
      "party: Resti in linea.",
      `agent: ${INTRO}`,
      `agent: ${QUESTION}`,
      "party: Sì, dica pure.",
      "agent: Le propongo martedì.",
    ]);
    expect(call.line.heard).toBe(INTRO + QUESTION + INTRO + QUESTION + "Le propongo martedì.");
    // The second conversation knows what the call is about and what was said in the first.
    const { prompt } = sim.eleven.conversation.opening!.conversation_config_override.agent.prompt;
    expect(prompt).toContain(CALLBACK_INPUT.goal);
    expect(prompt).toContain("Per gli uffici prema due.");
  });

  it("runs a tool that was sent twice only once, and still delivers the owner's message", async () => {
    const { eleven, calls } = sim;
    eleven.model = (heard) => {
      if (heard === "Prema due.")
        return [{ tool: "press_keys", args: { digits: "2" }, twice: true }];
      if (heard.includes("Chiudi subito")) return [{ say: "Devo chiudere, arrivederci." }];
      return [];
    };
    const run = await sim.owner();
    const call = await sim.answered(run);
    await vi.waitFor(() => expect(call.line.heard).toBe(INTRO + QUESTION), soon);
    await call.line.say("Prema due.");
    await vi.waitFor(() => expect(call.line.keys).toEqual(["2"]), soon);
    await calls.say(run, call.callId, "Chiudi subito");
    await vi.waitFor(() => expect(call.line.heard).toContain("Devo chiudere"), soon);
    expect(call.line.keys).toEqual(["2"]);
  });

  it("keeps a number the other person gave, which this engine sends as text", async () => {
    vi.stubEnv("SECONDFIRE_PHONE_CALLBACKS", "1");
    sim.eleven.model = (heard) =>
      heard === "Siamo in dodici."
        ? [{ tool: "save_answer", args: { field: "Ospiti", value: "12" } }]
        : [];
    const run = await sim.owner();
    const callback = { fields: [{ name: "Ospiti", type: "number" as const }] };
    const call = await sim.answered(run, { input: { ...CALLBACK_INPUT, callback } });
    await vi.waitFor(() => expect(call.line.heard).toBe(INTRO + QUESTION), soon);
    await call.line.say("Siamo in dodici.");
    await vi.waitFor(
      async () =>
        expect(await sim.calls.readForBot(run, call.callId)).toMatchObject({
          callback: { answers: [{ name: "Ospiti", value: 12 }] },
        }),
      soon,
    );
  });

  it("removes the agent when the line drops", async () => {
    const call = await sim.answered(await sim.owner());
    await vi.waitFor(() => expect(call.line.playing).toBe(true), soon);
    call.line.drop();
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
    await vi.waitFor(async () => expect(await call.said()).toHaveLength(2), soon);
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
  ])("speaks with the voice chosen in %o", async (voices, expected) => {
    await sim.place(await sim.owner(voices));
    const [agent] = [...sim.eleven.agents.values()];
    expect(agent!.conversation_config.tts.voice_id).toBe(expected);
  });

  it("does not dial with a chosen voice the account no longer has", async () => {
    await refuses(await sim.owner({ settings: "voice_gone" }), "La voce scelta non è disponibile");
    const own = { settings: "voice_second", bot: "voice_gone" };
    await refuses(await sim.owner(own), "La voce assegnata a Caller non è disponibile");
  });

  it("does not dial while the saved key is missing or refused", async () => {
    const run = await sim.owner();
    sim.eleven.key = null;
    await refuses(run, "non accetta la chiave collegata");
    const missing = await sim.owner();
    await db.fixture(() => db.prisma.secret.deleteMany({ where: { userId: missing.userId } }));
    await refuses(missing, "La chiave di ElevenLabs non è più disponibile");
  });

  it("does not dial with another language model or without an address for the call", async () => {
    sim.eleven.forcedModel = "some-other-model";
    await refuses(await sim.owner(), "non permette il modello linguistico");
    sim.eleven.forcedModel = undefined;
    sim.eleven.signStatus = 403;
    await refuses(await sim.owner(), "La chiamata non è partita");
  });

  it("does not dial while the server that takes the audio does not offer these voices", async () => {
    await sim.withoutOffer();
    await refuses(await sim.owner(), "Il server che riceve le telefonate non offre ancora");
    expect(sim.eleven.requests).toEqual([]);
  });

  it("opens with the connection it was prepared with, whatever Settings says by then", async () => {
    const run = await sim.owner();
    const placed = await sim.place(run);
    if (!("ok" in placed)) throw new Error(placed.error);
    const signed = () => sim.eleven.requests.filter(({ path }) => path.includes("signed")).length;
    expect(signed()).toBe(1);
    await db.fixture(() =>
      db.prisma.userVoiceCredential.updateMany({
        where: { userId: run.userId },
        data: { provider: "google" },
      }),
    );
    const { externalId } = await db.row(placed.callId);
    const line = sim.connect(sim.bridge(), externalId!);
    await vi.waitFor(() => expect(line.heard).toContain(INTRO), soon);
    // Nothing is asked of the account while the other person waits.
    expect(signed()).toBe(1);
    expect(sim.eleven.agents.size).toBe(1);
  });

  it("lets a call that was already placed go on after the installation turned it off", async () => {
    const call = await sim.answered(await sim.owner());
    vi.stubEnv("SECONDFIRE_PHONE_AGENT_VOICES", "");
    await call.process.drain();
    const line = sim.connect(sim.bridge(), call.externalId);
    await vi.waitFor(() => expect(line.heard).toContain(INTRO), soon);
    line.close();
    await call.completed();
    await gone();
  });

  it("stays in the app only until the installation allows it on the phone", async () => {
    vi.stubEnv("SECONDFIRE_PHONE_AGENT_VOICES", "");
    await expect(sim.place(await sim.owner())).resolves.toEqual({
      error: expect.stringContaining("funziona solo nell’app"),
    });
    expect(sim.eleven.requests).toEqual([]);
  });
});
