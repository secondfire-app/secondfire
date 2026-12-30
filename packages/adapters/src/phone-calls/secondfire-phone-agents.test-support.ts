import { randomUUID } from "node:crypto";
import type { BackgroundJob } from "@secondfire/adapter-kit";
import { runAsSystem } from "@secondfire/db";
import { vi } from "vitest";
import type { WebSocket } from "ws";
import { InMemoryRealtimeFanout } from "../notifications/realtime.js";
import { context } from "../providers/voice/elevenlabs/secondfire-live.test-support.js";
import { openElevenPhone } from "../providers/voice/elevenlabs/secondfire-phone.js";
import {
  FAKE_KEY,
  FakeElevenLabs,
} from "../providers/voice/elevenlabs/secondfire-phone.test-support.js";
import { EncryptedSecretStore } from "../secrets/secrets.js";
import type { phoneCallFixture } from "./phone-call.test-support.js";
import { CALLER_NAME, fakeJobs, PHONE_CALL_INPUT } from "./phone-call.test-support.js";
import { PhoneCallBridge } from "./phone-call-bridge.js";
import type { PlaceCallInput } from "./phone-call-request.js";
import type { PlaceCallRun } from "./phone-call-service.js";
import { PhoneLine } from "./secondfire-phone-line.test-support.js";
import { offerPhoneAgentVoices } from "./secondfire-phone-voices-offer.js";
import type { PhoneExitTimes } from "./secondfire-phone-watch.js";

export const INTRODUCTION = `Salve, sono un assistente di intelligenza artificiale e chiamo per conto di ${CALLER_NAME}. La chiamata viene trascritta.`;
export const QUESTION = "Ha un momento?";
/** For what happens by itself in a call that runs in real time. */
export const soon = { timeout: 15_000, interval: 25 };

export const CALLBACK_INPUT: PlaceCallInput = {
  ...PHONE_CALL_INPUT,
  name: "Marta Bianchi",
  goal: "Conferma il preventivo inventato per tre scrivanie",
  facts: [{ label: "Codice pratica", value: "00749" }],
  language: "Italian",
};

/** The whole path of a phone call: emulated network, real bridge and service, fake ElevenLabs. */
export function elevenPhoneSimulator(db: ReturnType<typeof phoneCallFixture>) {
  vi.stubEnv("SECONDFIRE_PHONE_AGENT_VOICES", "1");
  const eleven = new FakeElevenLabs();
  const realtime = new InMemoryRealtimeFanout();
  const secrets = new EncryptedSecretStore("only-for-this-test");
  const { calls, telephony, jobs } = db.service({ realtime, secrets });
  let stopOffering = offerPhoneAgentVoices(db.prisma);
  const bridges: PhoneCallBridge[] = [];
  const lines: PhoneLine[] = [];

  async function saveKey(userId: string, key: string) {
    const { id, ciphertext } = await secrets.put(key, {
      ...context,
      userId,
      spaceId: "",
    });
    return db.prisma.secret.create({ data: { id, userId, kind: "voice", ciphertext } });
  }

  /** A user whose voice is ElevenLabs, with the voice picked in Settings and for the bot. */
  async function owner(voices: { settings?: string; bot?: string } = {}) {
    const run = await db.seed();
    await db.fixture(async () => {
      const secret = await saveKey(run.userId, FAKE_KEY);
      const where = { userId: run.userId };
      await db.prisma.userVoiceCredential.updateMany({
        where,
        data: { provider: "elevenlabs", secretId: secret.id },
      });
      if (voices.settings)
        await db.prisma.userVoicePreference.updateMany({
          where: { credential: where },
          data: { voiceId: voices.settings },
        });
      if (voices.bot)
        await db.prisma.bot.update({ where: { id: run.botId }, data: { voiceId: voices.bot } });
      await db.prisma.user.update({ where: { id: run.userId }, data: { locale: "it" } });
    });
    return run;
  }

  const place = (run: PlaceCallRun, input = CALLBACK_INPUT, effectKey: string = randomUUID()) =>
    runAsSystem("agent run tool call", () => calls.place(run, input, effectKey, {}));

  /** One API process. */
  function bridge(exitTimes?: Partial<PhoneExitTimes>) {
    const made = new PhoneCallBridge({
      prisma: db.prisma,
      jobs: fakeJobs(),
      realtime,
      service: calls,
      exitTimes,
      review: async (_, { answer }) => (answer?.includes("Non chiamate più") ? "block" : "clear"),
      openRealtime: (_, request) =>
        openElevenPhone(
          { ...request, apiKey: request.phoneAgent!.apiKey },
          context,
          eleven.connect,
        ),
    });
    bridges.push(made);
    return made;
  }

  /** The network connects the call it was last told to, as Twilio does. */
  function connect(process: PhoneCallBridge, externalId: string) {
    const line = new PhoneLine(eleven.spoken);
    lines.push(line);
    process.accept(line as unknown as WebSocket);
    line.start(externalId, telephony.calls.get(externalId)!.stream.parameters);
    return line;
  }

  async function answered(
    run: PlaceCallRun,
    { exitTimes, input }: { exitTimes?: Partial<PhoneExitTimes>; input?: PlaceCallInput } = {},
  ) {
    const result = await place(run, input);
    if (!("ok" in result)) throw new Error(result.error);
    const { callId } = result;
    const externalId = (await db.row(callId)).externalId!;
    const process = bridge(exitTimes);
    const line = connect(process, externalId);
    const transcript = async () => (await calls.transcript(run, callId)).lines;
    return {
      callId,
      externalId,
      process,
      line,
      transcript,
      /** What was said, without the notes. */
      said: async () =>
        (await transcript())
          .filter(({ speaker }) => speaker !== "note")
          .map(({ speaker, text }) => `${speaker}: ${text}`),
      /** The network reports the end of the call. */
      completed: () => calls.observe({ externalId, status: "completed" }),
    };
  }

  /** The jobs still waiting to remove the agents of a call, as the queue keeps them. */
  function waiting(callId: string) {
    const queued = new Map<
      string | undefined,
      Extract<BackgroundJob, { name: "phone_call.agent" }>
    >();
    for (const [, job] of jobs.enqueueIn.mock.calls as unknown as [unknown, BackgroundJob][])
      if (job.name === "phone_call.agent" && job.payload.callId === callId)
        queued.set(job.replaceKey, job);
    for (const [, key] of jobs.cancelIn.mock.calls as unknown as [unknown, string][])
      queued.delete(key);
    return [...queued.values()];
  }

  /** Runs those jobs, as the worker does. */
  async function sweep(callId: string) {
    for (const { payload } of waiting(callId)) await calls.agents.sweep(payload);
  }

  /** The server that takes the audio stops offering these voices, or runs an older release. */
  async function withoutOffer() {
    await stopOffering();
    stopOffering = async () => {};
  }

  async function close() {
    for (const line of lines) line.close();
    await Promise.all(bridges.map((made) => made.drain()));
    await stopOffering();
    await eleven.close();
    vi.unstubAllEnvs();
  }

  return {
    eleven,
    calls,
    telephony,
    jobs,
    secrets,
    owner,
    saveKey,
    place,
    bridge,
    connect,
    answered,
    waiting,
    sweep,
    withoutOffer,
    close,
  };
}
