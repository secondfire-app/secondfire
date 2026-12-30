import type {
  AdapterContext,
  JobPublisher,
  PhoneAgentSession,
  SecretStore,
} from "@secondfire/adapter-kit";
import { RetryJobLaterError } from "@secondfire/adapter-kit";
import type { PhoneCallLine } from "@secondfire/contracts";
import { ClientError, deadlineSignal } from "@secondfire/core";
import type { HeldLease, PrismaClient, ThreadEvents } from "@secondfire/db";
import {
  appendEventInTransaction,
  createThreadMessageInTransaction,
  findDefaultVoiceCredential,
  runAsSystem,
  runAsTenant,
  THREAD_LOCK_TRANSACTION_OPTIONS,
} from "@secondfire/db";
import { bestEffort, getLogger } from "@secondfire/logging";
import type { PhoneAgents } from "../voice/secondfire-phone-agent.js";
import { PhoneAgentError } from "../voice/secondfire-phone-agent.js";
import { lineChange } from "../voice/secondfire-phone-handover.js";
import { createVoiceProvider } from "../voice/voice-factory.js";
import { resolveVoiceKey } from "../voice/voice-model-connection.js";
import { knownVoiceProvider } from "../voice/voice-providers.js";
import { CALL_AGENT_TOOLS } from "./call-agent.tool-definition.js";
import { initialFacts } from "./callback/plan.js";
import { callbackToolsFor } from "./callback/session.js";
import { readPhoneCallLines } from "./phone-call-readers.js";
import { mediaPending } from "./phone-call-recovery.js";
import type { PlaceCallInput } from "./phone-call-request.js";
import type { PhoneAgentAttempt } from "./secondfire-phone-agent-ledger.js";
import { PhoneAgentLedger } from "./secondfire-phone-agent-ledger.js";
import type { EndingLine } from "./secondfire-phone-ending.js";
import { endPhoneCall, PhoneOpeningError } from "./secondfire-phone-ending.js";
import { phoneLanguage } from "./secondfire-phone-language.js";
import { PhoneModelError, phoneAgentVoices } from "./secondfire-phone-model.js";
import { phoneOpening } from "./secondfire-phone-opening.prompt.js";
import type { PhoneEnding, PhoneRefusal } from "./secondfire-phone-texts.js";
import { leftAgentText, leftAgentTime, refusalText } from "./secondfire-phone-texts.js";
import { phoneAgentVoicesOffered } from "./secondfire-phone-voices-offer.js";

const NEXT_LOOK_MS = 5 * 60_000;
/** An account that has refused for this long needs a person. */
const GIVE_UP_MS = 24 * 60 * 60_000;
/** A call is on record this soon after its agent, unless it was never placed. */
const PLACING_MS = 2 * 60_000;

type Owner = { userId: string; spaceId: string };
type Call = Owner & { id: string; botId: string; threadId: string };
type Connection = {
  agents: PhoneAgents;
  provider: string;
  secretId: string;
  apiKey: string;
  voiceId: string;
};

/** Stops a placement. What the owner is told depends on the account and the bot. */
class Refused extends Error {
  constructor(readonly why: PhoneRefusal) {
    super(why);
  }
}

type Deps = {
  prisma: PrismaClient;
  jobs: JobPublisher;
  events: Pick<ThreadEvents, "notify">;
  secrets?: SecretStore;
};

const voiceName = (provider: string) => knownVoiceProvider(provider)?.catalog.name ?? provider;

/**
 * The agents some voice providers need for a phone call: made before dialing, kept over a restart,
 * and removed once the call is over. Does nothing for every other provider.
 */
export class PhoneCallAgents {
  private readonly ledger: PhoneAgentLedger;

  constructor(private readonly deps: Deps) {
    this.ledger = new PhoneAgentLedger(deps);
  }

  /**
   * Makes and checks the agent before a line is bought or anyone is dialed. The connection chosen
   * here is the one the call opens with. Unless kept, the agent is removed on leaving the scope.
   */
  async prepare(placing: Call, input: PlaceCallInput, limits: { maxCallMinutes: number }) {
    let attempt: PhoneAgentAttempt | undefined;
    let error: string | undefined;
    try {
      attempt = await this.make(placing, input, limits.maxCallMinutes * 60);
    } catch (cause) {
      if (!(cause instanceof PhoneModelError)) throw cause;
      error = cause.message;
    }
    let kept = false;
    return {
      error,
      keep: async () => {
        kept = true;
        if (attempt)
          await bestEffort("record a placed agent", this.ledger.update(attempt, { placed: true }));
      },
      [Symbol.asyncDispose]: async () => {
        if (attempt && !kept) await bestEffort("remove an unused voice agent", this.clean(attempt));
      },
    };
  }

  /**
   * What the live session needs, from what was prepared before dialing. Neither a server that
   * takes over nor a preference changed meanwhile can bring in another account or a new agent.
   */
  async session(...asked: Parameters<PhoneCallAgents["prepared"]>) {
    try {
      return await this.prepared(...asked);
    } catch (error) {
      if (error instanceof PhoneOpeningError) throw error;
      throw new PhoneOpeningError("What the call was prepared with could not be read", {
        cause: error,
      });
    }
  }

  private async prepared(
    call: Call,
    live: { name?: string | null; transcript: readonly PhoneCallLine[]; onHold: boolean },
  ) {
    const attempt = await this.carrying(call);
    if (!attempt) {
      if (await this.chosen(call))
        throw new PhoneOpeningError("The call was prepared for another voice");
      return {};
    }
    const apiKey = await this.key(attempt);
    if (!apiKey) throw new PhoneOpeningError("The key the call was prepared with is gone");
    const { language } = attempt;
    // What they said since the last words of ours they heard, and nobody answered.
    const heard = live.transcript
      .slice(live.transcript.findLastIndex(({ speaker }) => speaker === "agent") + 1)
      .flatMap(({ speaker, text }) => (speaker === "party" ? text : []));
    const left = lineChange(heard.at(-1) ?? "")?.kind === "leaving";
    const untold = left ? "left" : "new";
    const listener = live.onHold ? "held" : attempt.told ? "told" : untold;
    return {
      phoneAgent: {
        id: attempt.agentId!,
        provider: attempt.provider,
        apiKey,
        language,
        address: attempt.address,
        opening: { ...phoneOpening(language, live.name?.trim() || undefined), listener, heard },
      } satisfies PhoneAgentSession,
    };
  }

  /** The attempt whose agent carries the call. */
  private async carrying({ id }: { id: string }) {
    const attempts = (await this.ledger.ofCall(id)).filter(({ address }) => address);
    return attempts.find(({ placed }) => placed) ?? attempts.at(-1);
  }

  /** The call's lines so far, once those on their way have been `written`. */
  async said({ id }: { id: string }, written: Promise<unknown>) {
    await written;
    const call = await runAsSystem("read what was said on a call", () =>
      this.deps.prisma.phoneCall.findUniqueOrThrow({
        where: { id },
        select: { id: true, transcript: true },
      }),
    );
    return readPhoneCallLines(call);
  }

  /** Records whether whoever listens now has heard the whole introduction. */
  async listener(call: { id: string }, told: boolean, lease: HeldLease) {
    const attempt = await this.carrying(call);
    if (!attempt) throw new Error("The call has no agent on record");
    await this.ledger.update(attempt, { told }, lease);
  }

  /** Closes an answered call that cannot go on, for a reason its owner can read. */
  end(why: PhoneEnding, line: EndingLine) {
    return endPhoneCall(why, () => this.reader(line.call.userId), line);
  }

  /** Removes a finished call's agents now. Each has a job that looks again. */
  release({ id: callId }: { id: string }) {
    const remove = async () => {
      for (const attempt of await this.ledger.ofCall(callId)) await this.clean(attempt);
    };
    void bestEffort("remove a call's voice agent", remove());
  }

  /** The job behind every attempt: a restart, a crash or a lost answer still ends in removal. */
  async sweep({ attemptId }: { attemptId: string }) {
    const attempt = await this.ledger.find(attemptId);
    if (!attempt) return;
    if (await this.busy(attempt)) throw new RetryJobLaterError(NEXT_LOOK_MS);
    if ((await this.clean(attempt)) !== "later") return;
    if (Date.now() - attempt.startedAt < GIVE_UP_MS) throw new RetryJobLaterError(NEXT_LOOK_MS);
    await this.leave(attempt);
  }

  /** See `releasePhoneAgents`. */
  async releaseConnection(userId: string, provider: string, agents: PhoneAgents) {
    const attempts = await this.ledger.ofAccount(userId, provider);
    for (const attempt of attempts)
      if (await this.busy(attempt))
        throw new ClientError(
          "CONFLICT",
          "A phone call is using this voice. End it, then try again.",
        );
    const left: string[] = [];
    for (const attempt of attempts) {
      const outcome = await this.clean(attempt);
      if (outcome === "gone") continue;
      if (outcome === "later") await this.leave(attempt);
      left.push(await this.described(attempt, agents));
      // Told here, where the account is being let go. Nothing can be done with it after.
      await this.ledger.forget(attempt);
    }
    return left;
  }

  private async busy({ callId, startedAt }: PhoneAgentAttempt) {
    return runAsSystem("check whether a call still needs its agent", async () => {
      const call = await this.deps.prisma.phoneCall.findUnique({
        where: { id: callId },
        select: { status: true },
      });
      if (!call) return Date.now() - startedAt < PLACING_MS;
      return call.status !== "ended" || (await mediaPending(this.deps.prisma, callId));
    });
  }

  /** `left` once a person was told to look for it, `later` while asking again can still help. */
  private async clean(attempt: PhoneAgentAttempt): Promise<"gone" | "left" | "later"> {
    const agents = knownVoiceProvider(attempt.provider)?.phoneAgents;
    // Without the id the account gave, nothing there is certainly ours, so nothing is removed.
    const apiKey = agents && attempt.agentId && (await this.key(attempt));
    if (!apiKey || !attempt.agentId) return this.leave(attempt);
    const removed = await agents.remove({ apiKey, agentId: attempt.agentId });
    if (removed === "failed") return "later";
    if (removed === "denied") return this.leave(attempt);
    await this.ledger.forget(attempt);
    return "gone";
  }

  /**
   * Tells the owner which agent to look for, and stops looking. It is said in the chat the call
   * was asked from, which is there even when nobody was ever dialed.
   */
  private async leave(attempt: PhoneAgentAttempt): Promise<"left"> {
    const { callId, provider, userId, spaceId, threadId, botId } = attempt;
    getLogger().warn("phone_call.agent_left", { callId, provider });
    const agent = await this.described(attempt, knownVoiceProvider(provider)?.phoneAgents);
    const text = leftAgentText(await this.reader(userId), voiceName(provider), agent);
    const blocks = [{ kind: "text" as const, text }];
    const { prisma, events } = this.deps;
    const seq = await runAsSystem("name an agent to delete by hand", () =>
      prisma.$transaction(async (tx) => {
        // Another process may have said it already.
        const [open] = await tx.$queryRaw<
          unknown[]
        >`SELECT id FROM secrets WHERE id = ${attempt.id} FOR UPDATE`;
        if (!open) return;
        if (!(await tx.thread.findUnique({ where: { id: threadId }, select: { id: true } }))) {
          await this.ledger.stopLookingIn(tx, attempt);
          return;
        }
        const message = await createThreadMessageInTransaction(tx, {
          threadId,
          botId,
          role: "bot",
          blocks,
          clientNonce: `phone-agent-left:${attempt.id}`,
        });
        const event = await appendEventInTransaction(tx, {
          spaceId,
          threadId,
          botId,
          type: "thread.message.created",
          payload: { messageId: message.id, role: "bot", blocks },
        });
        await this.ledger.forgetIn(tx, attempt);
        return event.seq;
      }, THREAD_LOCK_TRANSACTION_OPTIONS),
    );
    if (seq !== undefined)
      void bestEffort("notify a message about a voice agent", events.notify(threadId, seq));
    return "left";
  }

  /** The agent's name and when it was made, as a person finds it in the account. */
  private async described({ callId, startedAt, userId }: PhoneAgentAttempt, agents?: PhoneAgents) {
    const madeAt = leftAgentTime(await this.reader(userId), startedAt);
    return `${agents?.nameOf(callId) ?? callId} (${madeAt})`;
  }

  /** Who reads what happened, and in which language. */
  reader(userId: string) {
    return runAsSystem("read a caller's language", () =>
      this.deps.prisma.user.findUnique({
        where: { id: userId },
        select: { locale: true, timezone: true },
      }),
    );
  }

  /** The connection a call would use now, when its provider needs an agent. */
  private chosen({ userId, spaceId }: Owner) {
    return runAsTenant({ userId, spaceId }, async () => {
      const credential = await findDefaultVoiceCredential(this.deps.prisma, { userId, spaceId });
      return credential && knownVoiceProvider(credential.provider)?.phoneAgents
        ? credential
        : undefined;
    });
  }

  /** The key of exactly this secret, or nothing once it was removed or replaced. */
  private async key({
    provider,
    secretId,
    ...owner
  }: Owner & { provider: string; secretId: string }) {
    const { prisma, secrets } = this.deps;
    if (!secrets) return undefined;
    const scope = { userId: owner.userId, spaceId: owner.spaceId };
    return runAsTenant(scope, async () => {
      const secret = await prisma.secret.findFirst({
        where: { id: secretId, userId: scope.userId, spaceId: null },
      });
      if (!secret) return undefined;
      const stored = await secrets.load(secret.ciphertext, secret.id);
      return resolveVoiceKey({ prisma, secretStore: secrets }, scope, provider, stored);
    });
  }

  private async make(call: Call, input: PlaceCallInput, maxSeconds: number) {
    const owner = { userId: call.userId, spaceId: call.spaceId };
    const credential = await this.chosen(owner);
    if (!credential) return undefined;
    const { provider, secretId, voiceId } = credential;
    const reader = await this.reader(call.userId);
    const startedAt = performance.now();
    let bot: { name: string; voiceId: string | null } | null = null;
    try {
      if (!phoneAgentVoices()) throw new Refused("server");
      const language = phoneLanguage(input.language, reader?.locale);
      if (!language) throw new Refused("language");
      const agents = knownVoiceProvider(provider)!.phoneAgents!;
      const apiKey = await this.key({ ...owner, provider, secretId });
      if (!apiKey) throw new Refused("secret");
      if (!(await phoneAgentVoicesOffered(this.deps.prisma))) throw new Refused("server");
      bot = await runAsSystem("read the calling bot's voice", () =>
        this.deps.prisma.bot.findUnique({
          where: { id: call.botId },
          select: { name: true, voiceId: true },
        }),
      );
      const connection = { agents, provider, secretId, apiKey, voiceId };
      const chosenVoice = await this.voice(call, connection, bot?.voiceId);
      const attempt = await this.ledger.start(
        { callId: call.id, userId: call.userId },
        {
          spaceId: call.spaceId,
          threadId: call.threadId,
          botId: call.botId,
          provider,
          secretId,
          language,
        },
      );
      try {
        const agentId = await agents.create({
          apiKey,
          callId: call.id,
          voiceId: chosenVoice,
          language,
          tools: [...CALL_AGENT_TOOLS, ...callbackToolsFor(initialFacts(input))],
          maxSeconds,
        });
        await this.ledger.update(attempt, { agentId });
        await this.ledger.update(attempt, {
          address: await agents.confirm({ apiKey, agentId }),
        });
      } catch (error) {
        // A plain refusal made nothing. Anything else may have, so its owner is told or it is removed.
        const nothing = !attempt.agentId && error instanceof PhoneAgentError && !error.uncertain;
        const removed: Promise<unknown> = nothing
          ? this.ledger.forget(attempt)
          : this.clean(attempt);
        await bestEffort("remove an agent that cannot be used", removed);
        throw error;
      }
      getLogger().info("phone_call.timing", {
        stage: "agent_ready",
        ms: Math.round(performance.now() - startedAt),
      });
      return attempt;
    } catch (error) {
      const why =
        error instanceof Refused
          ? error.why
          : error instanceof PhoneAgentError
            ? error.problem
            : undefined;
      if (!why) throw error;
      throw new PhoneModelError(refusalText(reader, why, voiceName(provider), bot?.name));
    }
  }

  /** The bot's own voice, then the one in Settings, then the first the account lists. */
  private async voice(call: Call, connection: Connection, botVoice: string | null | undefined) {
    const context: AdapterContext = {
      operationId: "phone-agent",
      traceId: call.id,
      spaceId: call.spaceId,
      userId: call.userId,
      botId: call.botId,
      signal: deadlineSignal(15_000),
    };
    const voices = await createVoiceProvider(connection.provider)
      .listVoices(connection.apiKey, context)
      .catch((error: unknown) => {
        const { code } = error as { code?: unknown };
        if (code === "VOICE_KEY_REJECTED") throw new PhoneAgentError("key");
        if (code === "VOICE_OUT_OF_CREDIT") throw new PhoneAgentError("credit");
        throw new PhoneAgentError("unavailable");
      });
    // A voice someone picked is never replaced without a word.
    const picked = botVoice || connection.voiceId;
    const chosen = picked ? voices.find(({ id }) => id === picked) : voices[0];
    if (!chosen) throw new Refused(botVoice ? "bot_voice" : "voice");
    return chosen.id;
  }
}

/**
 * Before a voice connection is removed or gets another key: removes every agent made with it,
 * while its key still opens the account. Returns the name and time of those a person has to look
 * for.
 */
export async function releasePhoneAgents(deps: Deps, userId: string, provider: string) {
  const agents = knownVoiceProvider(provider.trim())?.phoneAgents;
  if (!agents) return [];
  return new PhoneCallAgents(deps).releaseConnection(userId, provider.trim(), agents);
}
