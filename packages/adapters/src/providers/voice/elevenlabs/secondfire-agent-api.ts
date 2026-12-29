import { getLogger } from "@secondfire/logging";
import {
  readVoiceJson,
  VoiceProviderUnavailableError,
  voiceErrorDetail,
  voiceRequestError,
} from "../../../voice/voice-http.js";

// Requests about the temporary agents that carry live calls, in the app and on the phone.
const API = "https://api.elevenlabs.io/v1/convai";

const fields = new Set([
  "name",
  "platform_settings",
  "auth",
  "enable_auth",
  "privacy",
  "zero_retention_mode",
  "record_voice",
  "retention_days",
  "delete_audio",
  "delete_transcript_and_pii",
  "conversation_config",
  "agent",
  "language",
  "first_message",
  "prompt",
  "llm",
  "backup_llm_config",
  "asr",
  "user_input_audio_format",
  "tts",
  "model_id",
  "voice_id",
  "agent_output_audio_format",
  "conversation",
  "client_events",
  "agent_id",
  "dynamic_variables",
]);
const codes = new Set([
  "invalid_parameters",
  "invalid_request",
  "missing_required_field",
  "validation_error",
  "invalid_voice_id",
  "invalid_voice_settings",
  "invalid_model_id",
  "voice_not_found",
  "feature_not_available",
  "subscription_required",
  "missing_permissions",
  "invalid_api_key",
  "quota_exceeded",
  "value_error",
  "literal_error",
  "enum",
  "missing",
  "extra_forbidden",
  "string_type",
  "string_too_short",
  "string_too_long",
  "int_parsing",
  "bool_parsing",
  "dict_type",
  "model_type",
  "union_tag_invalid",
  "less_than",
  "greater_than",
  "greater_than_equal",
]);

// ElevenLabs returns either a single API error or a list of validation issues.
function refusalDetails(payload: unknown) {
  const detail = (payload as { detail?: unknown } | null)?.detail;
  return Array.isArray(detail)
    ? { issues: detail.slice(0, 5).map(refusalIssue) }
    : refusalIssue(detail);
}

export function refusalIssue(value: unknown) {
  const issue = value as Record<string, unknown> | null;
  const code = [issue?.code, issue?.status, issue?.type].find(
    (item) => typeof item === "string" && codes.has(item),
  );
  const path = Array.isArray(issue?.loc)
    ? issue.loc
    : typeof issue?.param === "string"
      ? issue.param.split(".")
      : [];
  const field = path.findLast((item: unknown) => typeof item === "string" && fields.has(item));
  return { code: code ?? "unknown", field: field ?? "unknown" };
}

export function isRetentionPlanRefusal(status: number, payload: unknown) {
  if (status !== 401 && status !== 403) return false;
  const { field, code } = refusalIssue((payload as { detail?: unknown } | null)?.detail);
  if (
    field === "zero_retention_mode" &&
    (code === "feature_not_available" || code === "subscription_required")
  )
    return true;
  const detail = voiceErrorDetail(payload).toLowerCase().replaceAll("_", " ");
  return (
    detail.includes("zero retention") &&
    (detail.includes("plan") || detail.includes("enterprise") || detail.includes("tier"))
  );
}

/** Any refusal about zero retention, whatever the plan or the status says. */
export function isRetentionRefusal(payload: unknown) {
  const detail = (payload as { detail?: unknown } | null)?.detail;
  const issues = Array.isArray(detail) ? detail.map(refusalIssue) : [refusalIssue(detail)];
  return (
    issues.some(({ field }) => field === "zero_retention_mode") ||
    /zero[ _-]retention|\bzrm\b/i.test(voiceErrorDetail(payload))
  );
}

/** A refused request. `payload` can quote the request, so it never leaves this folder. */
export class ElevenAgentError extends Error {
  constructor(
    readonly status: number,
    readonly payload: unknown,
    /** What the person may read. */
    readonly shown: Error,
  ) {
    super(`ElevenLabs answered ${status}`);
  }
}

export async function elevenAgentRequest<T>(
  apiKey: string,
  path: string,
  { step, signal, body }: { step: string; signal: AbortSignal; body?: object },
): Promise<T | null> {
  const response = await fetch(API + path, {
    method: body ? "POST" : "GET",
    headers: { "xi-api-key": apiKey, "content-type": "application/json" },
    redirect: "error",
    body: JSON.stringify(body),
    signal,
  }).catch(() => {
    throw new VoiceProviderUnavailableError();
  });
  if (!response.ok) {
    const payload = await readVoiceJson(response).catch(() => null);
    getLogger().warn("ElevenLabs live request failed", {
      step,
      status: response.status,
      ...refusalDetails(payload),
    });
    throw new ElevenAgentError(
      response.status,
      payload,
      voiceRequestError(response.status, "ElevenLabs", "starting a call", null),
    );
  }
  return (await readVoiceJson(response, { requireValid: true })) as T | null;
}

export function isElevenAgentId(id: unknown): id is string {
  return typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

/** True once the account no longer has the agent. */
export async function deleteElevenAgent(apiKey: string, id: string, signal: AbortSignal) {
  return (await removeElevenAgent(apiKey, id, signal)) === "removed";
}

/** `denied` when the key no longer opens the account, so asking again cannot help. */
export async function removeElevenAgent(
  apiKey: string,
  id: string,
  signal: AbortSignal,
): Promise<"removed" | "denied" | "failed"> {
  try {
    const response = await fetch(`${API}/agents/${id}`, {
      method: "DELETE",
      redirect: "error",
      headers: { "xi-api-key": apiKey },
      signal,
    });
    await response.body?.cancel();
    if (response.ok || response.status === 404) return "removed";
    return response.status === 401 || response.status === 403 ? "denied" : "failed";
  } catch {
    // A transport failure can contain credentials. Never forward the original error.
    return "failed";
  }
}

export function signedUrlPath(agentId: string) {
  return `/conversation/get-signed-url?agent_id=${agentId}`;
}

/** WebSocket close codes and HTTP statuses. Anything else a service sends is never written down. */
export function knownErrorCode(code: unknown) {
  const known =
    typeof code === "number" &&
    Number.isInteger(code) &&
    ((code >= 400 && code < 600) ||
      (code >= 1_000 && code < 1_016) ||
      (code >= 3_000 && code < 5_000));
  return known ? code : undefined;
}

/** Accepts only the agent's own conversation address, so audio cannot be sent elsewhere. */
export function conversationUrl(signedUrl: unknown, agentId: string): URL {
  const url = typeof signedUrl === "string" ? URL.parse(signedUrl) : null;
  if (
    url?.origin !== "wss://api.elevenlabs.io" ||
    url.pathname !== "/v1/convai/conversation" ||
    url.username ||
    url.password ||
    url.searchParams.get("agent_id") !== agentId ||
    !(url.searchParams.get("token") || url.searchParams.get("conversation_signature"))
  ) {
    throw new VoiceProviderUnavailableError();
  }
  return url;
}
