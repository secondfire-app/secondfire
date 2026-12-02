import type { SecretStore } from "@rakazo/adapter-kit";
import { VoiceAccountError } from "@rakazo/adapter-kit";
import { assertNoClaudeSubscriptionToken } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { KOALA_COMPANY_VOICE_REQUIRED, resolveCompanyVoice } from "./koala-company-voice.js";

/**
 * A voice connection's secret when it authenticates with one of the account's model connections
 * to the same provider instead of a key of its own. It holds no token: each request reads the
 * model connection, so a refresh or reconnect there carries over. Without `credentialId`, as
 * saved before a connection could be chosen, it uses the provider's preferred connection.
 */
export function modelConnectionVoiceSecret(credentialId?: string): string {
  return JSON.stringify(
    credentialId ? { kind: "model_connection", credentialId } : { kind: "model_connection" },
  );
}

/** The model connection a voice secret names, or undefined when the secret is a key. */
export function parseModelConnectionVoiceSecret(
  plaintext: string,
): { credentialId?: string } | undefined {
  // A pasted key is never parsed: only the exact shape written above counts.
  if (!plaintext.startsWith('{"kind":"model_connection"')) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(plaintext);
  } catch {
    return undefined;
  }
  if (!parsed || typeof parsed !== "object" || !("kind" in parsed)) return undefined;
  if (parsed.kind !== "model_connection") return undefined;
  const credentialId = "credentialId" in parsed ? parsed.credentialId : undefined;
  if (credentialId !== undefined && (typeof credentialId !== "string" || !credentialId)) {
    return undefined;
  }
  // Anything but exactly what modelConnectionVoiceSecret writes, such as an extra field, is a key.
  if (plaintext !== modelConnectionVoiceSecret(credentialId)) return undefined;
  return credentialId ? { credentialId } : {};
}

export function isModelConnectionVoiceSecret(plaintext: string): boolean {
  return parseModelConnectionVoiceSecret(plaintext) !== undefined;
}

export type VoiceKeyDeps = {
  prisma: PrismaClient;
  secretStore: Pick<SecretStore, "load" | "put">;
  mcpAllowPrivateEndpoint?: boolean;
};

/** A legacy personal key or account link never authorizes a voice request. */
export async function resolveVoiceKey(
  deps: VoiceKeyDeps,
  scope: { userId: string; spaceId: string; botId?: string },
  provider: string,
  plaintext: string,
  signal?: AbortSignal,
): Promise<string> {
  assertNoClaudeSubscriptionToken(plaintext);
  if (provider === "macos" && plaintext === "macos") return "macos";
  const link = parseModelConnectionVoiceSecret(plaintext);
  if (!link?.credentialId || !/^[a-f0-9]{64}$/.test(link.credentialId))
    throw new VoiceAccountError(undefined, KOALA_COMPANY_VOICE_REQUIRED);
  return (await resolveCompanyVoice(deps, scope, provider, link.credentialId, "synthesize", signal))
    .apiKey;
}
