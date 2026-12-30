import { RetryJobLaterError } from "@secondfire/adapter-kit";
import { storedMessageBlocks } from "@secondfire/db";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { phoneCallFixture, postgresOnly } from "./phone-call.test-support.js";
import { PhoneAgentLedger } from "./secondfire-phone-agent-ledger.js";
import { releasePhoneAgents } from "./secondfire-phone-agents.js";
import {
  CALLBACK_INPUT,
  elevenPhoneSimulator,
  soon,
} from "./secondfire-phone-agents.test-support.js";

describe.runIf(postgresOnly)("the temporary agent of a call", { timeout: 40_000 }, () => {
  const db = phoneCallFixture();
  let sim: ReturnType<typeof elevenPhoneSimulator>;
  beforeEach(() => {
    sim = elevenPhoneSimulator(db);
  });
  afterEach(async () => {
    await sim.close();
  });
  afterAll(() => db.close());

  const gone = () => vi.waitFor(() => expect(sim.eleven.agents.size).toBe(0), soon);
  const deps = () => ({
    prisma: db.prisma,
    jobs: sim.jobs,
    events: { notify: vi.fn(async () => {}) },
    secrets: sim.secrets,
  });

  /** What the owner reads in the chat the call was asked from. */
  const told = async ({ threadId }: { threadId: string }) => {
    const messages = await db.fixture(() =>
      db.prisma.message.findMany({ where: { threadId, role: "bot" } }),
    );
    return messages
      .flatMap((message) => storedMessageBlocks(message))
      .flatMap((block) => (block.kind === "text" ? block.text : []));
  };
  const named = (name: string) =>
    expect.stringMatching(new RegExp(`${name} \\(.*\\d{2}:\\d{2}:\\d{2}.*\\).*eliminalo`));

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
    agents.set("agent_copy", structuredClone(made));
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

  it.each([
    ["there", false],
    ["gone", true],
  ])(
    "is never removed when its id did not arrive, and is named in the chat (%s)",
    async (_, gone) => {
      const { eleven } = sim;
      eleven.losesAnswer = true;
      const run = await sim.owner();
      const dialed = sim.telephony.calls.size;
      await expect(sim.place(run)).resolves.toEqual({
        error: expect.stringContaining("non è pronto per la telefonata"),
      });
      expect(sim.telephony.calls.size).toBe(dialed);
      const [[id, agent]] = [...eleven.agents] as [
        [string, NonNullable<ReturnType<typeof eleven.agents.get>>],
      ];
      if (gone) eleven.agents.clear();
      const [callId] = attempted();
      await sim.sweep(callId!);
      await sim.sweep(callId!);
      expect([...eleven.agents.keys()]).toEqual(gone ? [] : [id]);
      // Only what was made for this call is ever asked of the account.
      expect(eleven.requests.map(({ method, path }) => `${method} ${path}`)).toEqual([
        "GET /voices",
        "POST /convai/agents/create",
      ]);
      expect(await told(run)).toEqual([named(agent.name)]);
      expect(sim.waiting(callId!)).toEqual([]);
    },
  );

  it("is named, not removed, when its id arrived but could not be kept", async () => {
    const { eleven } = sim;
    const run = await sim.owner();
    const keep = vi
      .spyOn(PhoneAgentLedger.prototype, "update")
      .mockRejectedValue(new Error("The database is away"));
    await expect(sim.place(run)).rejects.toThrow("away");
    keep.mockRestore();
    const [agent] = [...eleven.agents.values()];
    expect(eleven.requests.some(({ method }) => method === "DELETE")).toBe(false);
    expect(await told(run)).toEqual([named(agent!.name)]);
  });

  it("is named again later when the first message could not be saved", async () => {
    const { eleven } = sim;
    eleven.losesAnswer = true;
    const run = await sim.owner();
    const say = vi
      .spyOn(PhoneAgentLedger.prototype, "forgetIn")
      .mockRejectedValue(new Error("The database is away"));
    await sim.place(run);
    say.mockRestore();
    expect(await told(run)).toEqual([]);
    const [callId] = attempted();
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 5 * 60_000 });
    await sim.sweep(callId!);
    vi.useRealTimers();
    expect(await told(run)).toHaveLength(1);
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
    await vi.waitFor(async () => expect(await told(run)).toEqual([named(agent!.name)]), soon);
    await vi.waitFor(() => expect(sim.waiting(call.callId)).toEqual([]), soon);
  });

  it("is named with its time when the key is replaced, even with its id never known", async () => {
    const { eleven } = sim;
    const run = await sim.owner();
    const call = await placed(run);
    const [agent] = [...eleven.agents.values()];
    // The other server stopped before it could say anything about it.
    const attempts = new PhoneAgentLedger({ ...deps(), jobs: sim.jobs });
    const [attempt] = await attempts.ofCall(call.callId);
    await attempts.update(attempt!, { agentId: undefined });
    await db.fixture(() =>
      db.prisma.phoneCall.update({ where: { id: call.callId }, data: { status: "ended" } }),
    );
    const left = await releasePhoneAgents(deps(), run.userId, "elevenlabs");
    expect(left).toEqual([expect.stringMatching(/^Secondfire call .* \(.*\d{2}:\d{2}:\d{2}.*\)$/)]);
    expect(left[0]).toContain(agent!.name);
    expect(await told(run)).toEqual([named(agent!.name)]);
    expect(eleven.agents.size).toBe(1);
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
    await vi.waitFor(async () => expect(await told(run)).toHaveLength(1), soon);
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
