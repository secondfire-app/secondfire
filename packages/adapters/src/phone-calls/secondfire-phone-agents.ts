import type { AdapterContext, JobPublisher, SecretStore } from "@secondfire/adapter-kit";
import { RetryJobLaterError } from "@secondfire/adapter-kit";
import type { PhoneCallLine } from "@secondfire/contracts";
import { ClientError, deadlineSignal } from "@secondfire/core";
import type { PrismaClient, ThreadEvents } from "@secondfire/db";
import {
  findDefaultVoiceCredential,
  runAsSystem,
  runAsTenant,
  THREAD_LOCK_TRANSACTION_OPTIONS,
} from "@secondfire/db";
import { bestEffort, getLogger } from "@secondfire/logging";
import type { PhoneAgents } from "../voice/secondfire-phone-agent.js";
import { PhoneAgentError } from "../voice/secondfire-phone-agent.js";
import { createVoiceProvider } from "../voice/voice-factory.js";
import { resolveVoiceKey } from "../voice/voice-model-connection.js";
import { knownVoiceProvider } from "../voice/voice-providers.js";
import { CALL_AGENT_TOOLS } from "./call-agent.tool-definition.js";
import { initialFacts } from "./callback/plan.js";
import { callbackToolsFor } from "./callback/session.js";
import { changePhoneCallCard } from "./phone-call-cards.js";
import { mediaPending } from "./phone-call-recovery.js";
import type { PlaceCallInput } from "./phone-call-request.js";
import type { PhoneAgentAttempt } from "./secondfire-phone-agent-ledger.js";
import { PhoneAgentLedger } from "./secondfire-phone-agent-ledger.js";
import type { EndingLine } from "./secondfire-phone-ending.js";
import { endPhoneCall, PhoneOpeningError } from "./secondfire-phone-ending.js";
import { phoneLanguage } from "./secondfire-phone-language.js";
import { PhoneModelError, phoneAgentVoices } from "./secondfire-phone-model.js";
import { phoneOpening, wasIntroduced } from "./secondfire-phone-opening.prompt.js";
import type { PhoneEnding, PhoneRefusal } from "./secondfire-phone-texts.js";
import { leftAgentText, refusalText } from "./secondfire-phone-texts.js";
import { phoneAgentVoicesOffered } from "./secondfire-phone-voices-offer.js";

const NEXT_LOOK_MS = 5 * 60_000;
/** By then the account's list shows every agent made before, so a missing one was never made. */
const LIST_SETTLES_MS = 60 * 60_000;
/** An account that has refused for this long needs a person. */
const GIVE_UP_MS = 24 * 60 * 60_000;
/** A call is on record this soon after its agent, unless it was never placed. */
const PLACING_MS = 2 * 60_000;

type Owner = { userId: string; spaceId: string };
type Call = Owner & { id: string; botId: string };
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
 * The agents some voice providers need for a phone call: made before dialing, found again after a
 * restart, and removed once the call is over. Does nothing for every other provider.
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
  async session(
    call: Call,
    live: { name?: string | null; transcript: readonly PhoneCallLine[]; onHold: boolean },
  ) {
    const attempts = (await this.ledger.ofCall(call.id)).filter(({ address }) => address);
    const attempt = attempts.find(({ placed }) => placed) ?? attempts.at(-1);
    if (!attempt) {
      if (await this.chosen(call))
        throw new PhoneOpeningError("The call was prepared for another voice");
      return {};
    }
    const apiKey = await this.key(attempt);
    if (!apiKey) throw new PhoneOpeningError("The key the call was prepared with is gone");
    const { language } = attempt;
    const opening = phoneOpening(language, live.name?.trim() || undefined);
    const heard = live.transcript.flatMap(({ speaker, text }) => (speaker === "party" ? text : []));
    return {
      phoneAgent: {
        id: attempt.agentId!,
        provider: attempt.provider,
        apiKey,
        language,
        address: attempt.address,
        ...(!live.onHold &&
          !wasIntroduced(opening, live.transcript) && { opening: { ...opening, heard } }),
      },
    };
  }

  /** Closes an answered call that cannot go on, for a reason its owner can read. */
  async end(why: PhoneEnding, line: EndingLine) {
    return endPhoneCall(why, await this.reader(line.call.userId), line);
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
    if ((await this.clean(attempt)) === "gone") return;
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
      left.push(agents.nameOf(attempt.callId));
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
    const apiKey = agents && (await this.key(attempt));
    if (!apiKey) return this.leave(attempt);
    if (!attempt.agentId) {
      // Its answer was lost. Only an agent that carries this attempt's own proof is ours.
      const found = await agents.find({ apiKey, ...attempt });
      if (found === "failed") return "later";
      if (found === "denied" || found.ids.length > 1) return this.leave(attempt);
      if (!found.ids.length) {
        if (Date.now() - attempt.startedAt < LIST_SETTLES_MS) return "later";
        await this.ledger.forget(attempt);
        return "gone";
      }
      await this.ledger.update(attempt, { agentId: found.ids[0] });
    }
    const removed = await agents.remove({ apiKey, agentId: attempt.agentId! });
    if (removed === "failed") return "later";
    if (removed === "denied") return this.leave(attempt);
    await this.ledger.forget(attempt);
    return "gone";
  }

  /** Tells the owner which agent to look for, on the card of its call, and stops looking. */
  private async leave(attempt: PhoneAgentAttempt): Promise<"left"> {
    const { callId, provider, userId } = attempt;
    const agent = knownVoiceProvider(provider)?.phoneAgents?.nameOf(callId) ?? callId;
    getLogger().warn("phone_call.agent_left", { callId, provider });
    const text = leftAgentText(await this.reader(userId), voiceName(provider), agent);
    const { prisma, events } = this.deps;
    const changed = await runAsSystem("name an agent to delete by hand", () =>
      prisma.$transaction(async (tx) => {
        const call = await tx.phoneCall.findUnique({
          where: { id: callId },
          select: { id: true, threadId: true, outcome: true },
        });
        if (!call) return;
        const outcome = [call.outcome, text].filter(Boolean).join(" ");
        const card = await changePhoneCallCard(tx, call, (block) => ({ ...block, outcome }), true);
        await tx.phoneCall.update({ where: { id: callId }, data: { outcome } });
        return card && { threadId: call.threadId, seq: card.seq };
      }, THREAD_LOCK_TRANSACTION_OPTIONS),
    );
    await this.ledger.forget(attempt);
    if (changed)
      void bestEffort(
        "notify a phone call card change",
        events.notify(changed.threadId, changed.seq),
      );
    return "left";
  }

  /** Who reads what happened, and in which language. */
  reader(userId: string) {
    return runAsSystem("read a caller's language", () =>
      this.deps.prisma.user.findUnique({ where: { id: userId }, select: { locale: true } }),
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
        { ...owner, callId: call.id },
        { provider, secretId, language },
      );
      try {
        const agentId = await agents.create({
          apiKey,
          callId: call.id,
          proof: attempt.proof,
          startedAt: attempt.startedAt,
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
        // A plain refusal made nothing. Anything else may have, so its job keeps looking.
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
 * while its key still opens the account. Returns the names of those a person has to look for.
 */
export async function releasePhoneAgents(deps: Deps, userId: string, provider: string) {
  const agents = knownVoiceProvider(provider.trim())?.phoneAgents;
  if (!agents) return [];
  return new PhoneCallAgents(deps).releaseConnection(userId, provider.trim(), agents);
}
