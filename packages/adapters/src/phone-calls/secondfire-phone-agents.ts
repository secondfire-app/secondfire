import type {
  AdapterContext,
  JobPublisher,
  PhoneCallAgentOwner,
  SecretStore,
} from "@secondfire/adapter-kit";
import { phoneCallAgentJob, RetryJobLaterError } from "@secondfire/adapter-kit";
import { deadlineSignal } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import {
  findDefaultVoiceCredential,
  findVoiceCredential,
  runAsSystem,
  runAsTenant,
} from "@secondfire/db";
import { bestEffort, getLogger } from "@secondfire/logging";
import type { PhoneAgentProblem, PhoneAgents } from "../voice/secondfire-phone-agent.js";
import { PhoneAgentError } from "../voice/secondfire-phone-agent.js";
import { createVoiceProvider } from "../voice/voice-factory.js";
import { resolveVoiceKey } from "../voice/voice-model-connection.js";
import { knownVoiceProvider } from "../voice/voice-providers.js";
import { CALL_AGENT_TOOLS } from "./call-agent.tool-definition.js";
import { initialFacts } from "./callback/plan.js";
import { callbackToolsFor } from "./callback/session.js";
import { mediaPending } from "./phone-call-recovery.js";
import type { PlaceCallInput } from "./phone-call-request.js";
import { PhoneModelError, phoneAgentVoices } from "./secondfire-phone-model.js";
import { phoneOpening } from "./secondfire-phone-opening.prompt.js";

/** Past ringing, so the first look finds a call that is over or under way. */
const FIRST_LOOK_MS = 3 * 60_000;
const NEXT_LOOK_MS = 5 * 60_000;
const DEFAULT_LANGUAGE = "it";
const LANGUAGES =
  "ar bg cs da de el en es fi fr hi hr hu id it ja ko ms nl no pl pt ro ru sk sv ta tr uk vi zh".split(
    " ",
  );

type Owner = { userId: string; spaceId: string };
type Call = Owner & {
  id: string;
  botId: string;
  language?: string | null;
  facts: unknown;
  maxSeconds: number;
};
type Connection = { agents: PhoneAgents; provider: string; apiKey: string; voiceId: string };

const normal = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** The code of a language named in English, in Italian or in the language itself. */
export function phoneLanguage(name: string | null | undefined, locale?: string | null): string {
  const wanted = normal(name ?? "");
  const named =
    wanted &&
    LANGUAGES.find((code) =>
      ["en", "it", code].some(
        (shown) =>
          code === wanted ||
          normal(new Intl.DisplayNames(shown, { type: "language" }).of(code) ?? "") === wanted,
      ),
    );
  const own = locale?.split("-")[0]?.toLowerCase();
  return named || LANGUAGES.find((code) => code === own) || DEFAULT_LANGUAGE;
}

function refusal(problem: PhoneAgentProblem, provider: string, italian: boolean) {
  const name = knownVoiceProvider(provider)?.catalog.name ?? provider;
  const [it, en] = {
    retention: [
      `Il tuo account ${name} non permette la conservazione zero dei dati, che per le telefonate è obbligatoria. La chiamata non è partita. Serve un piano ${name} che la includa, oppure un altro fornitore in Impostazioni → Voce.`,
      `Your ${name} account does not allow zero data retention, which phone calls require. The call was not placed. Use a ${name} plan that includes it, or choose another provider in Voice settings.`,
    ],
    voice: [
      `La voce scelta non è disponibile nel tuo account ${name}. La chiamata non è partita. Scegline un’altra in Impostazioni → Voce.`,
      `The chosen voice is not available in your ${name} account. The call was not placed. Choose another in Voice settings.`,
    ],
    key: [
      `${name} non accetta la chiave collegata. La chiamata non è partita. Controlla la chiave e i suoi permessi per gli agenti in Impostazioni → Voce.`,
      `${name} does not accept the connected key. The call was not placed. Check the key and its agent permissions in Voice settings.`,
    ],
    credit: [
      `Il tuo account ${name} ha finito il credito. La chiamata non è partita.`,
      `Your ${name} account is out of credit. The call was not placed.`,
    ],
    unavailable: [
      `${name} non è pronto per la telefonata. La chiamata non è partita. Riprova tra poco.`,
      `${name} is not ready for the phone call. The call was not placed. Try again shortly.`,
    ],
  }[problem];
  return new PhoneModelError((italian ? it : en)!);
}

/**
 * The agents some voice providers need for a phone call: made before dialing, found again after a
 * restart, and removed once the call is over. Does nothing for every other provider.
 */
export class PhoneCallAgents {
  constructor(
    private readonly deps: {
      prisma: PrismaClient;
      jobs: JobPublisher;
      secrets?: SecretStore;
    },
  ) {}

  /** Makes the agent before anyone is dialed. Unless kept, it is removed on leaving the scope. */
  async prepare(
    placing: Omit<Call, "language" | "facts" | "maxSeconds">,
    input: PlaceCallInput,
    limits: { maxCallMinutes: number },
  ) {
    const call = {
      ...placing,
      language: input.language,
      facts: initialFacts(input),
      maxSeconds: limits.maxCallMinutes * 60,
    };
    let agent: Awaited<ReturnType<PhoneCallAgents["create"]>>;
    let error: string | undefined;
    try {
      agent = await this.create(call);
    } catch (cause) {
      if (!(cause instanceof PhoneModelError)) throw cause;
      error = cause.message;
    }
    let kept = false;
    const parameters: Record<string, string> = agent ? { agent: agent.id } : {};
    return {
      error,
      parameters,
      keep: () => {
        kept = true;
      },
      [Symbol.asyncDispose]: async () => {
        // The backup job stays: another attempt at the same call may have an agent of its own.
        if (agent && !kept)
          await bestEffort(
            "remove an unused voice agent",
            agent.agents.remove({ apiKey: agent.apiKey, callId: call.id, agentId: agent.id }),
          );
      },
    };
  }

  /** What the live session needs. A call taken over without its agent gets a new one. */
  async session(
    call: Call,
    agentId: string | undefined,
    owner: { name?: string | null; opens: boolean },
  ) {
    const id = agentId || (await this.create(call))?.id;
    if (!id) return {};
    const language = phoneLanguage(call.language, (await this.user(call.userId))?.locale);
    return {
      phoneAgent: {
        id,
        language,
        ...(owner.opens && { opening: phoneOpening(language, owner.name?.trim() || undefined) }),
      },
    };
  }

  /** Removes a finished call's agents now. The job still looks again: a new agent can be missing from the account's list. */
  release({ id: callId, userId, spaceId }: Owner & { id: string }) {
    if (!phoneAgentVoices()) return;
    const remove = async () => {
      const connection = await this.connection({ userId, spaceId });
      await connection?.agents.remove({ apiKey: connection.apiKey, callId });
    };
    void bestEffort("remove a call's voice agent", remove());
  }

  /** The job behind every agent: a restart, a crash or a lost answer still ends in removal. */
  async sweep(callId: string, { provider, agentId, ...owner }: PhoneCallAgentOwner) {
    const busy = await runAsSystem("check whether a call still needs its agent", async () => {
      const call = await this.deps.prisma.phoneCall.findUnique({
        where: { id: callId },
        select: { status: true },
      });
      return (call && call.status !== "ended") || (await mediaPending(this.deps.prisma, callId));
    });
    if (busy) throw new RetryJobLaterError(NEXT_LOOK_MS);
    const connection = await this.connection(owner, provider);
    if (!connection) {
      getLogger().warn("phone_call.agent_unreachable", { callId, provider });
      return;
    }
    const { agents, apiKey } = connection;
    const removed = await Promise.all([
      agents.remove({ apiKey, callId }),
      agentId === undefined || agents.remove({ apiKey, callId, agentId }),
    ]);
    if (!removed.every(Boolean)) throw new Error("A phone call's voice agent could not be removed");
  }

  private user(userId: string) {
    return runAsSystem("read a caller's language", () =>
      this.deps.prisma.user.findUnique({ where: { id: userId }, select: { locale: true } }),
    );
  }

  private async connection(owner: Owner, provider?: string): Promise<Connection | undefined> {
    const { prisma, secrets } = this.deps;
    return runAsTenant(owner, async () => {
      const credential = provider
        ? await findVoiceCredential(prisma, owner, provider)
        : await findDefaultVoiceCredential(prisma, owner);
      const agents = credential && knownVoiceProvider(credential.provider)?.phoneAgents;
      if (!agents || !secrets) return undefined;
      const secret = await prisma.secret.findFirst({
        where: { id: credential.secretId, userId: owner.userId, spaceId: null },
      });
      if (!secret) return undefined;
      const stored = await secrets.load(secret.ciphertext, secret.id);
      return {
        agents,
        provider: credential.provider,
        voiceId: credential.voiceId,
        apiKey: await resolveVoiceKey(
          { prisma, secretStore: secrets },
          owner,
          credential.provider,
          stored,
        ),
      };
    });
  }

  private async create(call: Call) {
    if (!phoneAgentVoices()) return undefined;
    const owner = { userId: call.userId, spaceId: call.spaceId };
    const connection = await this.connection(owner);
    if (!connection) return undefined;
    const { agents, apiKey, provider } = connection;
    const locale = (await this.user(call.userId))?.locale;
    const startedAt = performance.now();
    try {
      const voiceId = await this.voice(call, connection);
      const removeLater = (agentId?: string) =>
        this.deps.jobs.enqueue(
          phoneCallAgentJob(
            call.id,
            { ...owner, provider, agentId },
            new Date(Date.now() + FIRST_LOOK_MS),
          ),
        );
      // Recorded first, so an agent made just before a crash is still removed.
      await removeLater();
      const id = await agents.create({
        apiKey,
        callId: call.id,
        voiceId,
        language: phoneLanguage(call.language, locale),
        tools: [...CALL_AGENT_TOOLS, ...callbackToolsFor(call.facts)],
        maxSeconds: call.maxSeconds,
      });
      await bestEffort("record a call's voice agent", removeLater(id));
      getLogger().info("phone_call.timing", {
        stage: "agent_ready",
        ms: Math.round(performance.now() - startedAt),
      });
      return { id, agents, apiKey };
    } catch (error) {
      if (!(error instanceof PhoneAgentError)) throw error;
      throw refusal(error.problem, provider, locale?.split("-")[0] === "it");
    }
  }

  /** The bot's own voice, then the one in Settings, then the first the account lists. */
  private async voice(call: Call, { provider, apiKey, voiceId }: Connection) {
    const context: AdapterContext = {
      operationId: "phone-agent",
      traceId: call.id,
      spaceId: call.spaceId,
      userId: call.userId,
      botId: call.botId,
      signal: deadlineSignal(15_000),
    };
    const voices = await createVoiceProvider(provider)
      .listVoices(apiKey, context)
      .catch(() => {
        throw new PhoneAgentError("unavailable");
      });
    const listed = (id: string | null | undefined) => voices.find((voice) => voice.id === id)?.id;
    const bot = await runAsSystem("read the calling bot's voice", () =>
      this.deps.prisma.bot.findUnique({ where: { id: call.botId }, select: { voiceId: true } }),
    );
    // A bot's voice may belong to another provider, so an unknown one is only skipped.
    const chosen = listed(bot?.voiceId) ?? (voiceId ? listed(voiceId) : voices[0]?.id);
    if (!chosen) throw new PhoneAgentError("voice");
    return chosen;
  }
}
