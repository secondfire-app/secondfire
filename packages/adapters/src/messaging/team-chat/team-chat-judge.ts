import { randomUUID } from "node:crypto";
import type { AgentRunModel, AgentRuntime, SecretStore } from "@rakazo/adapter-kit";
import { redactSecrets } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import {
  findModelCredential,
  findModelCredentialById,
  recordUsage,
  withKoalaModelSubject,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { outermostJsonObject } from "../../models/model-json.js";
import {
  modelProviderAllowed,
  modelProviderAllowlist,
} from "../../models/model-provider-allowlist.js";
import {
  companyModelForChoice,
  ORGANIZATION_MODEL_CONNECTION_PREFIX,
  resolveMemberMainModel,
} from "../../models/model-roles.js";
import { secretValuesToRedact } from "../../models/model-secret.js";
import { resolvedModelRunFields, resolveOrganizationModelKey } from "../../runs/turn/run-model.js";
import {
  cleanLine,
  renderTeamChatEngagementPrompt,
  teamChatEngagementInstructions,
  truncate,
} from "./team-chat-judge.prompt.js";

const MAX_REASON_CHARS = 240;
const DEFAULT_TIMEOUT_MS = 20_000;

export interface TeamChatEngagementMessage {
  eventId: string;
  senderId: string;
  senderName: string;
  content: string;
}

export interface TeamChatEngagementInput {
  bot: {
    id: string;
    spaceId: string;
    userId: string;
    name: string;
    modelProvider: string | null;
    modelId: string | null;
    modelCredentialId?: string | null;
  };
  channelId: string;
  channelName?: string;
  rules: string;
  messages: TeamChatEngagementMessage[];
}

export interface TeamChatEngagementDecision {
  act: boolean;
  reason?: string;
  askedByEventId?: string;
}

export interface TeamChatEngagementJudge {
  decide(input: TeamChatEngagementInput): Promise<TeamChatEngagementDecision>;
}

export function parseTeamChatEngagementDecision(
  raw: string | undefined,
): TeamChatEngagementDecision {
  if (!raw) return { act: false };
  const object = outermostJsonObject(raw);
  if (!object) return { act: false };
  try {
    const parsed = JSON.parse(object) as {
      act?: unknown;
      reason?: unknown;
      asked_by?: unknown;
    };
    if (parsed.act !== true) return { act: false };
    const reason =
      typeof parsed.reason === "string" ? truncate(parsed.reason, MAX_REASON_CHARS) : "";
    const askedByEventId =
      typeof parsed.asked_by === "string" ? cleanLine(parsed.asked_by).replace(/^\[|\]$/g, "") : "";
    return {
      act: true,
      ...(reason ? { reason } : {}),
      ...(askedByEventId ? { askedByEventId } : {}),
    };
  } catch {
    return { act: false };
  }
}

interface ModelTeamChatEngagementJudgeDeps {
  prisma: PrismaClient;
  runtime: AgentRuntime;
  secrets: SecretStore;
  deploymentProvider: string;
  deploymentModel: string;
  deploymentModelKey?: string;
  providerOverride?: string;
  modelOverride?: string;
  /** The instance flag (`MCP_ALLOW_PRIVATE_ENDPOINT`). */
  allowPrivateEndpoint?: boolean;
  timeoutMs?: number;
}

export class ModelTeamChatEngagementJudge implements TeamChatEngagementJudge {
  constructor(private readonly deps: ModelTeamChatEngagementJudgeDeps) {}

  async decide(input: TeamChatEngagementInput): Promise<TeamChatEngagementDecision> {
    const secretsToRedact: string[] = [];
    try {
      const resolved = await this.resolveModel(input.bot, (values) =>
        secretsToRedact.push(...values),
      );
      if (!resolved) return { act: false };
      secretsToRedact.push(
        ...secretValuesToRedact({
          kind: "openai_compatible",
          baseUrl: resolved.model.baseUrl ?? "",
          apiKey: resolved.model.apiKey,
          headers: resolved.model.headers,
        }),
      );
      // Standing rules can be time-based ("only during work hours"): judge them in the owner's zone.
      let ownerTimeZone: string | null | undefined;
      try {
        ownerTimeZone = (
          await this.deps.prisma.user.findUnique({
            where: { id: input.bot.userId },
            select: { timezone: true },
          })
        )?.timezone;
      } catch {
        // Timezone is optional context; a lookup failure must not prevent judging.
      }
      const prompt = renderTeamChatEngagementPrompt({
        botName: input.bot.name,
        channelId: input.channelId,
        channelName: input.channelName,
        rules: input.rules,
        messages: input.messages,
      });
      const judgeId = `team-chat-judge:${randomUUID()}`;
      let text = "";
      for await (const event of this.deps.runtime.run(
        {
          botId: input.bot.id,
          threadId: judgeId,
          runId: judgeId,
          gatewayPurpose: "giudice chat",
          usageOperationKind: "setup",
          onUsage: async (event) => {
            await recordUsage(this.deps.prisma, event, {
              spaceId: input.bot.spaceId,
              botId: input.bot.id,
              userId: input.bot.userId,
              operationId: judgeId,
              operationKind: "setup",
            });
          },
          prompt,
          instructions: teamChatEngagementInstructions(ownerTimeZone),
          history: [],
          tools: [],
          model: resolved.model,
        },
        {
          operationId: judgeId,
          traceId: judgeId,
          spaceId: input.bot.spaceId,
          userId: input.bot.userId,
          botId: input.bot.id,
          signal: AbortSignal.timeout(this.deps.timeoutMs ?? DEFAULT_TIMEOUT_MS),
        },
      )) {
        if (event.type === "done" && event.text) text = event.text;
        if (event.type === "usage" && !event.accounted) {
          await recordUsage(this.deps.prisma, event, {
            spaceId: input.bot.spaceId,
            botId: input.bot.id,
            userId: input.bot.userId,
            operationId: judgeId,
            operationKind: "setup",
          });
        }
      }
      return parseTeamChatEngagementDecision(text);
    } catch (error) {
      getLogger().error(
        "team chat engagement judge failed",
        redactSecrets(safeError(error), secretsToRedact),
      );
      return { act: false };
    }
  }

  private async resolveModel(
    bot: TeamChatEngagementInput["bot"],
    registerSecrets: (values: string[]) => void,
  ): Promise<{
    model: AgentRunModel;
  } | null> {
    const scope = { userId: bot.userId, spaceId: bot.spaceId, botId: bot.id };
    return withKoalaModelSubject(scope, async () => {
      const main = await resolveMemberMainModel({ prisma: this.deps.prisma }, scope);
      const explicitOverride = Boolean(this.deps.providerOverride && this.deps.modelOverride);
      const pinProvider = explicitOverride ? this.deps.providerOverride : bot.modelProvider;
      const pinModel = explicitOverride ? this.deps.modelOverride : bot.modelId;
      const allowed = modelProviderAllowlist();
      const usablePin = pinProvider && pinModel && modelProviderAllowed(allowed, pinProvider);
      if (explicitOverride && !usablePin) return null;
      const provider = usablePin ? pinProvider : (main?.provider ?? this.deps.deploymentProvider);
      const id = usablePin ? pinModel : (main?.modelId ?? this.deps.deploymentModel);
      if (!id || !provider || !modelProviderAllowed(allowed, provider)) return null;
      if (!usablePin && main && !main.organizationConnectionId) return null;
      const requested =
        !explicitOverride && usablePin && bot.modelCredentialId
          ? bot.modelCredentialId
          : main?.provider === provider && main.modelId === id && main.organizationConnectionId
            ? ORGANIZATION_MODEL_CONNECTION_PREFIX + main.organizationConnectionId
            : undefined;
      const connection = await companyModelForChoice(
        this.deps.prisma,
        scope,
        provider,
        id,
        requested,
      );
      if (!connection) return null;
      const resolved = await resolveOrganizationModelKey(
        {
          prisma: this.deps.prisma,
          secretStore: this.deps.secrets,
          mcpAllowPrivateEndpoint: this.deps.allowPrivateEndpoint,
        },
        scope,
        connection,
        provider,
        id,
        registerSecrets,
      );
      return {
        model: {
          provider,
          id,
          ...resolvedModelRunFields(
            resolved,
            main?.provider === provider && main.modelId === id ? main.thinkingLevel : undefined,
          ),
        },
      };
    });
  }
}

function safeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
