import { randomUUID } from "node:crypto";
import type { PhoneCallAgentOwner, SecretStore } from "@secondfire/adapter-kit";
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
import type { phoneCallFixture } from "./phone-call.test-support.js";
import { fakeJobs, PHONE_CALL_INPUT } from "./phone-call.test-support.js";
import { PhoneCallBridge } from "./phone-call-bridge.js";
import type { PlaceCallRun } from "./phone-call-service.js";
import { PhoneLine } from "./secondfire-phone-line.test-support.js";

export const CALLBACK_INPUT = {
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
  const secrets = { load: async () => FAKE_KEY } as unknown as SecretStore;
  const { calls, telephony, jobs } = db.service({ realtime, secrets });
  const bridges: PhoneCallBridge[] = [];
  const lines: PhoneLine[] = [];

  /** A user whose voice is ElevenLabs, with the voice picked in Settings and for the bot. */
  async function owner(voices: { settings?: string; bot?: string } = {}) {
    const run = await db.seed();
    await db.fixture(async () => {
      const secret = await db.prisma.secret.create({
        data: { userId: run.userId, kind: "voice", ciphertext: "fake" },
      });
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

  const place = (run: PlaceCallRun, input = CALLBACK_INPUT) =>
    runAsSystem("agent run tool call", () => calls.place(run, input, randomUUID(), {}));

  /** One API process. */
  function bridge() {
    const made = new PhoneCallBridge({
      prisma: db.prisma,
      jobs: fakeJobs(),
      realtime,
      service: calls,
      review: async () => "clear",
      openRealtime: (_, request) =>
        openElevenPhone({ ...request, apiKey: FAKE_KEY }, context, eleven.connect),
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

  async function answered(run: PlaceCallRun) {
    const result = await place(run);
    if (!("ok" in result)) throw new Error(result.error);
    const { callId } = result;
    const externalId = (await db.row(callId)).externalId!;
    const process = bridge();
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

  /** Runs the durable job left behind for a call's agents, as the worker does. */
  function sweep(callId: string) {
    const [job] = jobs.enqueue.mock.calls
      .map(([queued]) => queued)
      .filter(
        (queued) =>
          queued.name === "phone_call.recover" &&
          "agent" in queued.payload &&
          queued.payload.callId === callId,
      )
      .slice(-1);
    const { agent } = job!.payload as { agent: PhoneCallAgentOwner };
    return calls.agents.sweep(callId, agent);
  }

  async function close() {
    for (const line of lines) line.close();
    await Promise.all(bridges.map((made) => made.drain()));
    await eleven.close();
    vi.unstubAllEnvs();
  }

  return { eleven, calls, telephony, jobs, owner, place, bridge, connect, answered, sweep, close };
}
