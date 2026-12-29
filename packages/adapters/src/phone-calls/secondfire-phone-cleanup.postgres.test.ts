import { RetryJobLaterError } from "@secondfire/adapter-kit";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { phoneCallFixture, postgresOnly } from "./phone-call.test-support.js";
import { releasePhoneAgents } from "./secondfire-phone-agents.js";
import {
  CALLBACK_INPUT,
  elevenPhoneSimulator,
  soon,
} from "./secondfire-phone-agents.test-support.js";

const HOUR = 60 * 60_000;

describe.runIf(postgresOnly)("the temporary agent of a call", { timeout: 40_000 }, () => {
  const db = phoneCallFixture();
  let sim: ReturnType<typeof elevenPhoneSimulator>;
  beforeEach(() => {
    sim = elevenPhoneSimulator(db);
  });
  afterEach(async () => {
    vi.useRealTimers();
    await sim.close();
  });
  afterAll(() => db.close());

  const later = (ms: number) => vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + ms });
  const gone = () => vi.waitFor(() => expect(sim.eleven.agents.size).toBe(0), soon);
  const deps = () => ({
    prisma: db.prisma,
    jobs: sim.jobs,
    events: { notify: vi.fn(async () => {}) },
    secrets: sim.secrets,
  });

  async function placed(run: Awaited<ReturnType<typeof sim.owner>>) {
    const result = await sim.place(run);
    if (!("ok" in result)) throw new Error(result.error);
    const { externalId } = await db.row(result.callId);
    return {
      callId: result.callId,
      ends: () => sim.calls.observe({ externalId: externalId!, status: "no_answer" }),
    };
  }

  it("is removed by its id, while a copy with the same name stays", async () => {
    const { agents } = sim.eleven;
    const call = await placed(await sim.owner());
    const [[id, made]] = [...agents] as [[string, NonNullable<ReturnType<typeof agents.get>>]];
    agents.set("agent_copy", structuredClone({ ...made, tags: [] }));
    await call.ends();
    await vi.waitFor(() => expect([...agents.keys()]).toEqual(["agent_copy"]), soon);
    expect(sim.eleven.requests.filter(({ method }) => method === "DELETE")).toEqual([
      expect.objectContaining({ path: `/convai/agents/${id}` }),
    ]);
  });

  it("is removed later when the server stopped or the account refused", async () => {
    const { eleven } = sim;
    const call = await placed(await sim.owner());
    await expect(sim.sweep(call.callId)).rejects.toBeInstanceOf(RetryJobLaterError);
    expect(eleven.agents.size).toBe(1);
    eleven.deleteStatus = 500;
    await call.ends();
    await vi.waitFor(
      () => expect(eleven.requests.some(({ method }) => method === "DELETE")).toBe(true),
      soon,
    );
    await expect(sim.sweep(call.callId)).rejects.toBeInstanceOf(RetryJobLaterError);
    eleven.deleteStatus = 200;
    await sim.sweep(call.callId);
    expect(eleven.agents.size).toBe(0);
    expect(sim.waiting(call.callId)).toEqual([]);
  });

  it("is looked for until the account's list can be trusted when its id never arrived", async () => {
    const { eleven } = sim;
    eleven.losesAnswer = true;
    eleven.listLags = true;
    const run = await sim.owner();
    const dialed = sim.telephony.calls.size;
    await expect(sim.place(run)).resolves.toEqual({
      error: expect.stringContaining("non è pronto per la telefonata"),
    });
    expect(sim.telephony.calls.size).toBe(dialed);
    const [callId] = attempted();
    later(5 * 60_000);
    // An empty list proves nothing yet.
    await expect(sim.sweep(callId!)).rejects.toBeInstanceOf(RetryJobLaterError);
    eleven.listLags = false;
    await sim.sweep(callId!);
    expect(eleven.agents.size).toBe(0);
  });

  it("is given up as never made once the list has settled without it", async () => {
    sim.eleven.losesAnswer = true;
    await sim.place(await sim.owner());
    sim.eleven.agents.clear();
    const [callId] = attempted();
    later(2 * HOUR);
    await sim.sweep(callId!);
    expect(sim.waiting(callId!)).toEqual([]);
  });

  it("is never confused with another attempt at the same call", async () => {
    const { eleven } = sim;
    const run = await sim.owner();
    const effect = "the-same-approval";
    eleven.deleteStatus = 500;
    const [first, second] = await Promise.all([
      sim.place(run, CALLBACK_INPUT, effect),
      sim.place(run, CALLBACK_INPUT, effect),
    ]);
    expect(first).toEqual(second);
    expect(eleven.agents.size).toBe(2);
    const { callId } = first as { callId: string };
    expect(sim.waiting(callId)).toHaveLength(2);
    eleven.deleteStatus = 200;
    await sim.calls.observe({
      externalId: (await db.row(callId)).externalId!,
      status: "no_answer",
    });
    await gone();
    await vi.waitFor(() => expect(sim.waiting(callId)).toEqual([]), soon);
  });

  it("goes before the account is disconnected, but not during its call", async () => {
    const { eleven } = sim;
    const run = await sim.owner();
    const call = await placed(run);
    const release = () => releasePhoneAgents(deps(), run.userId, "elevenlabs");
    await expect(release()).rejects.toMatchObject({ code: "CONFLICT" });
    expect(eleven.agents.size).toBe(1);
    eleven.deleteStatus = 500;
    await call.ends();
    await vi.waitFor(
      () => expect(eleven.requests.some(({ method }) => method === "DELETE")).toBe(true),
      soon,
    );
    eleven.deleteStatus = 200;
    await expect(release()).resolves.toEqual([]);
    expect(eleven.agents.size).toBe(0);
  });

  it("is named to its owner when the key was already revoked", async () => {
    const { eleven } = sim;
    const run = await sim.owner();
    const call = await placed(run);
    const [agent] = [...eleven.agents.values()];
    eleven.key = null;
    await call.ends();
    await vi.waitFor(
      async () => expect((await db.row(call.callId)).outcome).toContain(agent!.name),
      soon,
    );
    expect(await db.card(run, call.callId)).toMatchObject({
      outcome: expect.stringContaining("eliminalo"),
    });
    await vi.waitFor(() => expect(sim.waiting(call.callId)).toEqual([]), soon);
  });

  it("is never looked for in an account connected later", async () => {
    const { eleven } = sim;
    const run = await sim.owner();
    const call = await placed(run);
    await db.fixture(async () => {
      const other = await sim.saveKey(run.userId, "only-for-another-fake-account");
      const where = { userId: run.userId };
      const { secretId } = await db.prisma.userVoiceCredential.findFirstOrThrow({ where });
      await db.prisma.userVoiceCredential.updateMany({ where, data: { secretId: other.id } });
      await db.prisma.secret.deleteMany({ where: { id: secretId } });
    });
    const before = eleven.requests.length;
    await call.ends();
    await vi.waitFor(
      async () => expect((await db.row(call.callId)).outcome).toContain("eliminalo"),
      soon,
    );
    expect(eleven.requests.slice(before)).toEqual([]);
  });

  /** The calls whose agents still have a job, although none was placed. */
  function attempted() {
    return (
      sim.jobs.enqueueIn.mock.calls as unknown as [unknown, { payload: { callId: string } }][]
    )
      .map(([, job]) => job.payload.callId)
      .filter(Boolean);
  }
});
