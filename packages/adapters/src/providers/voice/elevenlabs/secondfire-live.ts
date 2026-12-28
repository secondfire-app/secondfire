import type {
  AdapterContext,
  RealtimeVoiceSession,
  RealtimeVoiceSessionRequest,
} from "@secondfire/adapter-kit";
import { ClientError, deadlineSignal } from "@secondfire/core";
import { getLogger } from "@secondfire/logging";
import { isLoud } from "../../../voice/pcm-loudness.js";
import { openRealtimeSocket } from "../../../voice/realtime-ws.js";
import {
  readVoiceJson,
  VoiceProviderRefusedError,
  VoiceProviderUnavailableError,
  voiceErrorDetail,
  voiceLanguageHint,
  voiceRequestError,
} from "../../../voice/voice-http.js";
import { ELEVEN_AGENT_PROMPT, REPORT_PREFIX } from "./secondfire-live.prompt.js";
import { prepareWait } from "./secondfire-live-wait.js";
import { ReportReader } from "./secondfire-report-reader.js";

const API = "https://api.elevenlabs.io/v1/convai";
const FORMAT = "pcm_24000";

const DEFAULT_LANGUAGE = "it";

function callLanguage(request: RealtimeVoiceSessionRequest) {
  return voiceLanguageHint(request.language) ?? DEFAULT_LANGUAGE;
}

function agentConfig(request: RealtimeVoiceSessionRequest) {
  return {
    name: "Secondfire Live",
    platform_settings: {
      auth: { enable_auth: true },
      // Zero retention requires recording off and rejects scheduled deletion settings.
      privacy: { zero_retention_mode: true, record_voice: false },
    },
    conversation_config: {
      agent: {
        language: callLanguage(request),
        first_message: "",
        prompt: { prompt: ELEVEN_AGENT_PROMPT },
      },
      asr: { user_input_audio_format: FORMAT },
      tts: {
        model_id: "eleven_flash_v2_5",
        voice_id: request.voiceId,
        agent_output_audio_format: FORMAT,
      },
      conversation: {
        client_events: [
          "audio",
          "interruption",
          "user_transcript",
          "agent_response",
          "agent_response_complete",
          "ping",
        ],
      },
    },
  };
}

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

function refusalIssue(value: unknown) {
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

function isRetentionPlanRefusal(status: number, payload: unknown) {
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

async function agentRequest(
  request: RealtimeVoiceSessionRequest,
  path: string,
  signal: AbortSignal,
  body?: ReturnType<typeof agentConfig>,
): Promise<{ agent_id?: unknown; signed_url?: unknown } | null> {
  const response = await fetch(API + path, {
    method: body ? "POST" : "GET",
    headers: { "xi-api-key": request.apiKey, "content-type": "application/json" },
    redirect: "error",
    body: JSON.stringify(body),
    signal,
  }).catch(() => {
    throw new VoiceProviderUnavailableError();
  });
  if (!response.ok) {
    const payload = await readVoiceJson(response).catch(() => null);
    getLogger().warn("ElevenLabs live request failed", {
      step: body ? "create" : "sign",
      status: response.status,
      ...refusalDetails(payload),
    });
    const error = voiceRequestError(response.status, "ElevenLabs", "starting a call", null);
    const refused = error instanceof VoiceProviderRefusedError && error.status !== 429;
    if (!refused && !(body && isRetentionPlanRefusal(response.status, payload))) throw error;
    const { default: catalog } = await import("@secondfire/i18n/secondfire-catalog", {
      with: { type: "json" },
    });
    const copy = catalog.it.qWe11E;
    throw new VoiceProviderRefusedError(
      callLanguage(request) === "it" ? copy.translation : copy.message,
      response.status,
    );
  }
  return (await readVoiceJson(response, { requireValid: true })) as {
    agent_id?: unknown;
    signed_url?: unknown;
  } | null;
}

async function removeAgent(apiKey: string, id: string) {
  try {
    const response = await fetch(`${API}/agents/${id}`, {
      method: "DELETE",
      redirect: "error",
      headers: { "xi-api-key": apiKey },
      signal: deadlineSignal(10_000),
    });
    await response.body?.cancel();
    if (response.ok || response.status === 404) return;
  } catch {
    // A transport failure can contain credentials. Never forward the original error.
  }
  getLogger().warn("Could not remove the temporary ElevenLabs voice agent");
}

interface AgentEvent {
  type?: string;
  conversation_initiation_metadata_event?: {
    user_input_audio_format?: string;
    agent_output_audio_format?: string;
  };
  ping_event?: { event_id?: number };
  interruption_event?: { event_id?: number };
  audio_event?: { event_id?: number; audio_base_64?: string };
  user_transcription_event?: { user_transcript?: string; event_id?: number };
  agent_response_event?: { agent_response?: string };
  agent_response_complete_event?: { event_id?: number };
}

export async function openElevenLive(
  request: RealtimeVoiceSessionRequest,
  context: AdapterContext,
  connect: typeof openRealtimeSocket<RealtimeVoiceSession> = openRealtimeSocket,
): Promise<RealtimeVoiceSession> {
  const { apiKey, onEvent, delegation } = request;
  if (
    !delegation ||
    request.audioFormat !== "pcm16_24k" ||
    !request.tools.some((tool) => tool.name === "ask_bot")
  ) {
    throw new ClientError("BAD_REQUEST", "Start an ElevenLabs voice call in a bot chat.");
  }
  const signal = request.signal ?? context.signal;
  signal.throwIfAborted();
  // Finish creation even on hangup so the returned id can still be cleaned up.
  const agent = await agentRequest(
    request,
    "/agents/create",
    deadlineSignal(15_000),
    agentConfig(request),
  );
  const id = agent?.agent_id;
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id))
    throw new VoiceProviderUnavailableError();
  let removing: Promise<void> | undefined;
  const remove = () => (removing ??= removeAgent(apiKey, id));
  try {
    signal.throwIfAborted();
    const signed = await agentRequest(
      request,
      `/conversation/get-signed-url?agent_id=${id}`,
      deadlineSignal(15_000, signal),
    );
    const url = typeof signed?.signed_url === "string" ? URL.parse(signed.signed_url) : null;
    if (
      url?.origin !== "wss://api.elevenlabs.io" ||
      url.pathname !== "/v1/convai/conversation" ||
      url.username ||
      url.password ||
      url.searchParams.get("agent_id") !== id ||
      !(url.searchParams.get("token") || url.searchParams.get("conversation_signature"))
    ) {
      throw new VoiceProviderUnavailableError();
    }
    let ready = false;
    let lastTurn = -1;
    let turn = 0;
    let reader: ReportReader | undefined;
    return await connect(
      {
        providerName: "ElevenLabs",
        headers: {},
        url,
        signal: request.signal,
        onOpen(handle) {
          handle.send({
            type: "conversation_initiation_client_data",
            dynamic_variables: { bot_name: request.botName || "Secondfire" },
          });
        },
        onMessage(raw, handle) {
          let event: AgentEvent;
          try {
            event = JSON.parse(raw);
          } catch {
            return;
          }
          if (event?.type === "ping") {
            handle.send({ type: "pong", event_id: event.ping_event?.event_id });
            return;
          }
          if (!ready) {
            if (event?.type !== "conversation_initiation_metadata") return;
            const metadata = event.conversation_initiation_metadata_event;
            if (
              metadata?.user_input_audio_format !== FORMAT ||
              metadata.agent_output_audio_format !== FORMAT
            ) {
              handle.failBeforeOpen("Unexpected voice audio format.");
              return;
            }
            ready = true;
            if (delegation.context)
              handle.send({ type: "contextual_update", text: delegation.context });
            handle.markOpened();
            return;
          }
          switch (event?.type) {
            case "interruption":
              reader?.interruption(event.interruption_event?.event_id);
              break;
            case "audio": {
              const audio = event.audio_event;
              if (typeof audio?.audio_base_64 === "string")
                reader?.audio(audio.audio_base_64, audio.event_id);
              break;
            }
            case "user_transcript": {
              const line = event.user_transcription_event;
              const text =
                typeof line?.user_transcript === "string" ? line.user_transcript.trim() : "";
              if (!text || text.startsWith(REPORT_PREFIX)) return;
              if (typeof line?.event_id === "number") {
                if (line.event_id <= lastTurn) return;
                lastTurn = line.event_id;
              }
              // Only a final caller transcript can start work. No remote tool or approval channel.
              onEvent({ type: "party_speaking" });
              onEvent({ type: "transcript", speaker: "party", text });
              onEvent({ type: "delegation", callId: String(++turn) });
              reader?.callerSpoke();
              break;
            }
            case "agent_response": {
              const text = event.agent_response_event?.agent_response;
              if (typeof text === "string") reader?.words(text);
              break;
            }
            case "agent_response_complete":
              reader?.complete(event.agent_response_complete_event?.event_id);
              break;
          }
        },
        onClose(intentional) {
          void remove();
          reader?.finish();
          if (!intentional) onEvent({ type: "closed", error: "ElevenLabs ended the call." });
        },
      },
      context,
      (handle) => {
        const reports = new ReportReader(onEvent, (text) =>
          handle.send({ type: "user_message", text: REPORT_PREFIX + text }),
        );
        reader = reports;
        return {
          delegates: true,
          waitClip: prepareWait(request, callLanguage(request), FORMAT),
          language: request.language || DEFAULT_LANGUAGE,
          stopWorkOnEnd: true,
          appendAudio: (user_audio_chunk) => {
            if (isLoud(Buffer.from(user_audio_chunk, "base64"))) reports.callerLoud();
            return handle.send({ user_audio_chunk }, { dropIfBackedUp: true });
          },
          instruct: (text) => reports.read(text, false),
          toolResult(_id, text, respond) {
            if (respond) reports.read(text, true);
            else handle.send({ type: "contextual_update", text });
          },
          async close() {
            reports.finish();
            try {
              await handle.close();
            } finally {
              await remove();
            }
          },
        };
      },
    );
  } catch (error) {
    void remove();
    throw error;
  }
}
