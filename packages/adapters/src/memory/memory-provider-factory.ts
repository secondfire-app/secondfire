import type {
  AdapterContext,
  DurableMemoryScope,
  SecretStore,
  SemanticMemoryProvider,
} from "@rakazo/adapter-kit";
import type { MemoryProviderDescriptor } from "@rakazo/contracts";
import { settingsFieldProblem, visibleSettingsFields } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { KoalaModelGateway } from "../koala-model-gateway.js";
import { koalaGateway, requireKoalaGateway } from "../koala-model-gateway.js";
import type { MemoryProviderDefinition } from "./memory-provider-descriptor.js";
import { knownMemoryProvider, memoryProviders } from "./memory-providers.js";

export { MemoryProviderPrivateEndpointRequiredError } from "../providers/memory/serenity/serenity-memory-provider.js";

/** Deployment policy for credentialed external memory. Koala's space MCP is independent. */
export function externalMemoryProvidersEnabled(): boolean {
  return process.env.KOALA_EXTERNAL_MEMORY_PROVIDERS === "true";
}

export const externalMemoryDisabledMessage =
  "I fornitori di memoria esterni sono disattivati in questa installazione.";

function requireExternalMemoryProvider() {
  if (!externalMemoryProvidersEnabled()) throw new Error(externalMemoryDisabledMessage);
}

export interface MemoryProviderConnectionInput {
  provider: string;
  settings: Record<string, string>;
  credentials: Record<string, string>;
  /** When false, providers must not probe endpoints that classify as private. */
  allowPrivateEndpoint?: boolean;
}

export interface PreparedMemoryProviderConnection {
  provider: string;
  settings: Record<string, string>;
  credentials: Record<string, string>;
}

export interface ConfiguredMemoryProvider {
  provider: SemanticMemoryProvider;
  defaultScope: DurableMemoryScope;
}

export interface MemoryProviderResolver {
  resolve(spaceId: string): Promise<ConfiguredMemoryProvider | null>;
}

function historicalProvider(provider: string): MemoryProviderDefinition {
  const adapter = knownMemoryProvider(provider);
  if (!adapter) throw new Error(`Unknown memory provider "${provider}".`);
  return adapter;
}

function memoryProviderAdapter(provider: string): MemoryProviderDefinition {
  if (provider === "hindsight") throw new Error("Hindsight è escluso da Koala Team.");
  return historicalProvider(provider);
}

/** Every provider's settings form, in the order a Space picks from; the first is offered first. */
export function memoryProviderDescriptors(): MemoryProviderDescriptor[] {
  return Object.entries(memoryProviders)
    .filter(([id]) => id !== "hindsight")
    .map(
      ([
        id,
        {
          settings: { displayName, fields },
        },
      ]) => ({
        id,
        displayName,
        fields,
      }),
    );
}

/** One line naming a saved connection, or nothing for a provider this build does not have. */
export function memoryProviderConnectionLabel(
  provider: string,
  settings: Record<string, string>,
): string | undefined {
  return knownMemoryProvider(provider)?.settings.connectionLabel(settings);
}

/**
 * Refuses settings the provider's form would not send. Settings no field names are left to the
 * provider, and so are secrets: only it knows whether a key is needed where it connects.
 */
export function assertMemoryProviderSettings(
  provider: string,
  settings: Record<string, string>,
): void {
  const { fields } = historicalProvider(provider).settings;
  for (const field of visibleSettingsFields(fields, settings)) {
    if (field.kind === "secret") continue;
    const problem = settingsFieldProblem(field, settings);
    if (!problem) continue;
    if (problem.message) throw new Error(problem.message);
    if (problem.rule === "required") throw new Error(`${field.key} is required`);
    if (problem.rule === "length") throw new Error(`${field.key} is the wrong length`);
    throw new Error(`${field.key} is not one of its choices`);
  }
}

/** The stored settings an edit carries over because no field of the form holds them. */
export function keptMemoryProviderSettings(
  provider: string,
  stored: Record<string, string>,
): Record<string, string> {
  const kept = historicalProvider(provider).settings.keptSettings ?? [];
  return Object.fromEntries(
    kept.flatMap((key) => (stored[key] === undefined ? [] : [[key, stored[key]]])),
  );
}

/** Adapters classify their settings; callers enforce the deployment trust boundary. */
export function memoryProviderRequiresPrivateEndpoint(
  provider: string,
  settings: Record<string, string>,
): boolean {
  return memoryProviderAdapter(provider).requiresPrivateEndpoint(settings);
}

/** Where a provider's stored credentials would be sent and what they could read there. */
export function memoryProviderCredentialTarget(
  provider: string,
  settings: Record<string, string>,
): string {
  return memoryProviderAdapter(provider).credentialTarget(settings);
}

/**
 * Run provider-specific trust classification (DNS, etc.) without credentialed probes.
 * Callers must authorize private endpoints through operator configuration before prepare/probe.
 */
export async function classifyMemoryProviderSettings(
  provider: string,
  settings: Record<string, string>,
): Promise<Record<string, string>> {
  requireExternalMemoryProvider();
  const adapter = memoryProviderAdapter(provider);
  return adapter.classifySettings ? adapter.classifySettings(settings) : settings;
}

export async function prepareMemoryProviderConnection(
  input: MemoryProviderConnectionInput,
): Promise<PreparedMemoryProviderConnection> {
  requireExternalMemoryProvider();
  const prepared = await memoryProviderAdapter(input.provider).prepare(
    input.settings,
    input.credentials,
    { allowPrivateEndpoint: input.allowPrivateEndpoint },
  );
  return { provider: input.provider, ...prepared };
}

export function createMemoryProvider(
  provider: string,
  settings: Record<string, string>,
  credentials: Record<string, string>,
  connectionVersion?: string,
  gateway?: KoalaModelGateway,
): SemanticMemoryProvider {
  requireExternalMemoryProvider();
  const impl = memoryProviderAdapter(provider).create(settings, credentials, connectionVersion);
  // Deletion and polling act on records already stored. Knowledge reads, writes
  // and reflection may trigger remote embedding or inference with an undisclosed model.
  const denied = async (context: AdapterContext): Promise<never> =>
    requireKoalaGateway(gateway).call(
      {
        userId: context.userId,
        spaceId: context.spaceId,
        botId: context.botId,
        provider,
        model: "",
        method: "api-key",
        purpose: "memoria semantica",
        operation: "semantic",
      },
      async () => {
        throw new Error("Modello semantico non verificabile.");
      },
    );
  impl.recall = (_request, context) => denied(context);
  impl.save = (_request, context) => denied(context);
  if (impl.reflect) impl.reflect = (_request, context) => denied(context);
  if (impl.retainConversation) impl.retainConversation = (_request, context) => denied(context);
  return impl;
}

export function toStringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}

function decodeCredentials(provider: string, plaintext: string): Record<string, string> {
  try {
    const credentials = toStringRecord(JSON.parse(plaintext));
    if (Object.keys(credentials).length > 0) return credentials;
  } catch {
    // Configurations created before the generic provider boundary stored the API key directly.
  }
  const legacyCredentials = memoryProviderAdapter(provider).decodeLegacyCredentials?.(plaintext);
  if (legacyCredentials) return legacyCredentials;
  throw new Error(`Stored credentials for memory provider "${provider}" are invalid.`);
}

/** How a Space's own connection reads, from its row. */
export function spaceMemoryConnection(
  config: {
    provider: string;
    settings: unknown;
    defaultMemoryScope: string;
    secret: { id: string; ciphertext: string };
  },
  secrets: Pick<SecretStore, "load">,
) {
  return {
    provider: config.provider,
    settings: toStringRecord(config.settings),
    defaultMemoryScope: (config.defaultMemoryScope === "shared" ? "shared" : "isolated") as
      | "isolated"
      | "shared",
    loadCredentials: () => loadMemoryProviderCredentials(secrets, config.provider, config.secret),
  };
}

/** Decrypts a Space's stored provider credentials. */
export async function loadMemoryProviderCredentials(
  secrets: Pick<SecretStore, "load">,
  provider: string,
  secret: { id: string; ciphertext: string },
): Promise<Record<string, string>> {
  return decodeCredentials(provider, await secrets.load(secret.ciphertext, secret.id));
}

export class SpaceMemoryProviderResolver implements MemoryProviderResolver {
  constructor(
    private readonly prisma: Pick<PrismaClient, "spaceMemoryConfig" | "$executeRaw">,
    private readonly secrets: SecretStore,
  ) {}

  async resolve(spaceId: string): Promise<ConfiguredMemoryProvider | null> {
    if (!externalMemoryProvidersEnabled()) return null;
    const config = await this.prisma.spaceMemoryConfig.findUnique({
      where: { spaceId },
      include: { secret: true },
    });
    if (!config || config.provider === "hindsight") return null;
    const settings = toStringRecord(config.settings);
    if (memoryProviderRequiresPrivateEndpoint(config.provider, settings)) {
      // Saved configurations cannot bypass an operator's current network policy.
      if (process.env.MCP_ALLOW_PRIVATE_ENDPOINT !== "true") return null;
    }
    const adapter = memoryProviderAdapter(config.provider);
    try {
      await adapter.revalidate?.(settings);
    } catch {
      getLogger().warn("Semantic memory disabled: endpoint revalidation failed");
      return null;
    }
    const credentials = await loadMemoryProviderCredentials(
      this.secrets,
      config.provider,
      config.secret,
    );
    return {
      provider: createMemoryProvider(
        config.provider,
        settings,
        credentials,
        // Memory connection saves create a new secret ID when credentials change.
        JSON.stringify([config.id, config.secretId, config.provider]),
        koalaGateway(this.prisma),
      ),
      defaultScope: config.defaultMemoryScope === "shared" ? "shared" : "isolated",
    };
  }
}
