import { randomUUID } from "node:crypto";
import type { JobPublisher, SecretStore } from "@secondfire/adapter-kit";
import { phoneCallAgentJob, phoneCallAgentJobKey } from "@secondfire/adapter-kit";
import { deadlineSignal } from "@secondfire/core";
import type { HeldLease, Prisma, PrismaClient } from "@secondfire/db";
import { assertLeaseHeld, runAsSystem } from "@secondfire/db";
import { z } from "zod";
import { PHONE_OPENING_LANGUAGES } from "./secondfire-phone-opening.prompt.js";

const KIND = "phone_agent:";
/** Past ringing, so the first look finds a call that is over or under way. */
const FIRST_LOOK_MS = 3 * 60_000;

const attemptContent = z.object({
  spaceId: z.string(),
  /** The chat the call was asked from, where its owner is told of an agent that was left. */
  threadId: z.string(),
  botId: z.string(),
  provider: z.string(),
  language: z.enum(PHONE_OPENING_LANGUAGES),
  /** The very key the agent was made with. No other key is ever used on it. */
  secretId: z.string(),
  startedAt: z.number(),
  /** Missing when the answer that carries it was lost. Such an agent is never removed by us. */
  agentId: z.string().optional(),
  address: z.object({ url: z.string(), expiresAt: z.number() }).optional(),
  /** The call went out with this agent. */
  placed: z.boolean().optional(),
  /** Whoever listens on the line now has heard the whole introduction. */
  told: z.boolean().optional(),
});
type AttemptContent = z.infer<typeof attemptContent>;

/** One attempt at making an agent, from before the request until the agent is known to be gone. */
export type PhoneAgentAttempt = AttemptContent & { id: string; callId: string; userId: string };

type Row = { id: string; userId: string | null; kind: string; ciphertext: string };

/**
 * The record behind every temporary agent. It is written before the agent is made and removed
 * only after the agent is, with a job of its own, so neither a crash nor a second attempt at the
 * same call loses one. It is sealed: the address inside opens a conversation.
 */
export class PhoneAgentLedger {
  constructor(
    private readonly deps: { prisma: PrismaClient; jobs: JobPublisher; secrets?: SecretStore },
  ) {}

  async start(
    owner: { callId: string; userId: string },
    chosen: Pick<
      AttemptContent,
      "spaceId" | "threadId" | "botId" | "provider" | "secretId" | "language"
    >,
  ): Promise<PhoneAgentAttempt> {
    const attempt: PhoneAgentAttempt = {
      id: randomUUID(),
      ...owner,
      ...chosen,
      startedAt: Date.now(),
    };
    const ciphertext = await this.seal(attempt);
    await runAsSystem("record a phone agent before it is made", () =>
      this.deps.prisma.$transaction(async (tx) => {
        await tx.secret.create({
          data: {
            id: attempt.id,
            userId: owner.userId,
            spaceId: null,
            kind: KIND + owner.callId,
            ciphertext,
          },
        });
        await this.deps.jobs.enqueueIn(
          tx,
          phoneCallAgentJob(owner.callId, attempt.id, new Date(Date.now() + FIRST_LOOK_MS)),
        );
      }),
    );
    return attempt;
  }

  /** Changes only what is named, whatever another process recorded meanwhile. */
  async update(attempt: PhoneAgentAttempt, change: Partial<AttemptContent>, lease?: HeldLease) {
    await runAsSystem("record what is known about a phone agent", () =>
      this.deps.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM secrets WHERE id = ${attempt.id} FOR UPDATE`;
        if (lease) await assertLeaseHeld(tx, lease);
        const row = await tx.secret.findUnique({ where: { id: attempt.id } });
        if (!row) throw new Error("The phone agent is no longer on record");
        const ciphertext = await this.seal({ ...(await this.open(row)), ...change });
        await tx.secret.update({ where: { id: attempt.id }, data: { ciphertext } });
      }),
    );
    Object.assign(attempt, change);
  }

  /** The agent is gone, so nothing is left to look for. */
  forget(attempt: PhoneAgentAttempt) {
    return runAsSystem("forget a removed phone agent", () =>
      this.deps.prisma.$transaction((tx) => this.forgetIn(tx, attempt)),
    );
  }

  async forgetIn(tx: Prisma.TransactionClient, attempt: PhoneAgentAttempt) {
    await this.stopLookingIn(tx, attempt);
    await tx.secret.deleteMany({ where: { id: attempt.id } });
  }

  /** It stays on record, for when its account is disconnected. */
  stopLookingIn(tx: Prisma.TransactionClient, attempt: PhoneAgentAttempt) {
    return this.deps.jobs.cancelIn(tx, phoneCallAgentJobKey(attempt.id));
  }

  ofCall(callId: string) {
    return this.read({ kind: KIND + callId });
  }

  /** What `provider` may still hold for the account. */
  async ofAccount(userId: string, provider: string) {
    const attempts = await this.read({ userId, kind: { startsWith: KIND } });
    return attempts.filter((attempt) => attempt.provider === provider);
  }

  async find(id: string) {
    return (await this.read({ id, kind: { startsWith: KIND } }))[0];
  }

  private async read(where: {
    id?: string;
    userId?: string;
    kind: string | { startsWith: string };
  }) {
    const rows: Row[] = await runAsSystem("read the phone agents on record", () =>
      this.deps.prisma.secret.findMany({ where, orderBy: { createdAt: "asc" } }),
    );
    return Promise.all(rows.map((row) => this.open(row)));
  }

  private async open(row: Row): Promise<PhoneAgentAttempt> {
    const content = await this.secrets.load(row.ciphertext, row.id);
    return {
      ...attemptContent.parse(JSON.parse(content)),
      id: row.id,
      callId: row.kind.slice(KIND.length),
      userId: row.userId!,
    };
  }

  private async seal({ id, callId, userId, ...content }: PhoneAgentAttempt) {
    const { ciphertext } = await this.secrets.put(
      JSON.stringify(content),
      {
        operationId: "phone-agent",
        traceId: callId,
        userId,
        spaceId: content.spaceId,
        signal: deadlineSignal(15_000),
      },
      { recordId: id, ephemeral: true },
    );
    return ciphertext;
  }

  private get secrets() {
    if (!this.deps.secrets) throw new Error("Phone agents need the secret store");
    return this.deps.secrets;
  }
}
