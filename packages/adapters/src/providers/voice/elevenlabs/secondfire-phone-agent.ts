import type { RealtimeVoiceTool } from "@secondfire/adapter-kit";
import { deadlineSignal } from "@secondfire/core";
import type { PhoneAgentRequest, PhoneAgents } from "../../../voice/secondfire-phone-agent.js";
import { PhoneAgentError } from "../../../voice/secondfire-phone-agent.js";
import { voiceAccountIssue } from "../../../voice/voice-http.js";
import {
  conversationUrl,
  ElevenAgentError,
  elevenAgentRequest,
  isElevenAgentId,
  isRetentionRefusal,
  refusalIssue,
  removeElevenAgent,
  signedUrlPath,
} from "./secondfire-agent-api.js";
import {
  ELEVEN_FLAT_VALUE,
  ELEVEN_PHONE_PLACEHOLDER,
  ELEVEN_SKIP_TURN,
} from "./secondfire-phone.prompt.js";

/** Twilio's and ElevenLabs' name for the phone line's own format, so audio is never converted. */
export const PHONE_FORMAT = "ulaw_8000";
const REQUEST_MS = 15_000;
/** ElevenLabs' own bounds on a conversation. */
const [MIN_SECONDS, MAX_SECONDS] = [60, 7_200];

/** An address is good for 15 minutes. One this old is asked for again. */
const ADDRESS_MS = 13 * 60_000;

/**
 * The models that reply on a phone call, best first. Both are on ElevenLabs' list for zero
 * retention: https://elevenlabs.io/docs/eleven-agents/customization/privacy/zrm
 */
export const ELEVEN_PHONE_MODELS = ["gemini-3.5-flash", "claude-haiku-5-5"] as const;
const [MODEL, ...BACKUP_MODELS] = ELEVEN_PHONE_MODELS;

/**
 * Short answers that must not stop the voice. ElevenLabs skips an utterance made only of listed
 * terms, and its own lists hold acknowledgements such as "got it", never a "yes".
 */
const SHORT_ANSWERS: Record<string, string[]> = {
  it: [
    "pronto",
    "salve",
    "buongiorno",
    "buonasera",
    "chi parla",
    "chi è",
    "sì",
    "si",
    "certo",
    "ok",
    "okay",
    "va bene",
    "d'accordo",
    "esatto",
    "mh",
    "mhm",
    "ah",
    "eh",
  ],
  en: ["hello", "yes", "yeah", "yep", "sure", "ok", "okay", "right", "mm", "mhm", "uh-huh"],
};

type Property = {
  type?: string;
  description?: string;
  enum?: string[];
  anyOf?: unknown[];
};

function propertiesOf(tool: RealtimeVoiceTool) {
  return (tool.parameters.properties ?? {}) as Record<string, Property>;
}

function clientTool(tool: RealtimeVoiceTool) {
  const properties = Object.entries(propertiesOf(tool)).map(([name, property]) => [
    name,
    // ElevenLabs has no union of plain values, so such a value travels as text.
    property.anyOf
      ? { type: "string", description: ELEVEN_FLAT_VALUE }
      : {
          type: property.type,
          // Without a description the property is refused.
          description: property.description ?? name,
          ...(property.enum && { enum: property.enum }),
        },
  ]);
  const last = tool.name === "end_call";
  return {
    type: "client",
    name: tool.name,
    description: tool.description,
    parameters: {
      type: "object",
      properties: Object.fromEntries(properties),
      required: tool.parameters.required ?? [],
    },
    expects_response: true,
    response_timeout_secs: 60,
    // The goodbye is spoken in full before the line drops. Nothing is said ahead of other tools.
    execution_mode: last ? "post_tool_speech" : "immediate",
    pre_tool_speech: last ? "force" : "off",
  };
}

const nameOf = (callId: string) => `Secondfire call ${callId}`;

export function phoneAgentConfig(request: PhoneAgentRequest) {
  const { language } = request;
  return {
    name: nameOf(request.callId),
    platform_settings: {
      auth: { enable_auth: true },
      privacy: { zero_retention_mode: true, record_voice: false },
      // Someone who has picked up must never be put in a queue.
      queueing_config: { enabled: false },
      // What the call is about goes with the conversation, never into the stored agent.
      overrides: {
        conversation_config_override: {
          agent: { first_message: true, prompt: { prompt: true } },
        },
      },
    },
    conversation_config: {
      agent: {
        language,
        first_message: "",
        disable_first_message_interruptions: true,
        prompt: {
          prompt: ELEVEN_PHONE_PLACEHOLDER,
          llm: MODEL as string,
          backup_llm_config: { preference: "override", order: BACKUP_MODELS as string[] },
          tools: request.tools.map(clientTool),
          built_in_tools: {
            skip_turn: {
              type: "system",
              name: "skip_turn",
              description: ELEVEN_SKIP_TURN,
              params: { system_tool_type: "skip_turn" },
            },
          },
        },
      },
      asr: { user_input_audio_format: PHONE_FORMAT },
      turn: {
        speculative_turn: true,
        // Words said over the introduction are written down and answered after it.
        transcribe_on_disabled_interruptions: true,
        ...(SHORT_ANSWERS[language] && {
          interruption_ignore_term_languages: [language],
          merge_with_default_ignore_terms: true,
          interruption_ignore_terms: SHORT_ANSWERS[language],
        }),
      },
      tts: {
        model_id: "eleven_flash_v2_5",
        voice_id: request.voiceId,
        agent_output_audio_format: PHONE_FORMAT,
      },
      conversation: {
        max_duration_seconds: Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, request.maxSeconds)),
        client_events: [
          "audio",
          "interruption",
          "user_transcript",
          "agent_response",
          "agent_response_correction",
          "agent_response_complete",
          "client_tool_call",
          "agent_tool_response",
          "client_error",
          "ping",
        ],
      },
    },
  };
}

function problem(error: unknown): PhoneAgentError {
  if (error instanceof PhoneAgentError) return error;
  // No answer, or one that says the service broke, leaves open whether the request was carried out.
  if (!(error instanceof ElevenAgentError)) return new PhoneAgentError("unavailable", true);
  const { status, payload } = error;
  if (status >= 500) return new PhoneAgentError("unavailable", true);
  if (isRetentionRefusal(payload)) return new PhoneAgentError("retention");
  const { field, code } = refusalIssue((payload as { detail?: unknown } | null)?.detail);
  if (field === "voice_id" || code === "invalid_voice_id" || code === "voice_not_found")
    return new PhoneAgentError("voice");
  if (field === "llm" || field === "backup_llm_config") return new PhoneAgentError("model");
  const issue = voiceAccountIssue(status, payload);
  if (issue === "VOICE_OUT_OF_CREDIT" || code === "quota_exceeded")
    return new PhoneAgentError("credit");
  if (status === 401 || issue === "VOICE_KEY_REJECTED" || code === "missing_permissions")
    return new PhoneAgentError("key");
  return new PhoneAgentError(status === 429 ? "unavailable" : "refused");
}

type StoredAgent = {
  platform_settings?: {
    privacy?: { zero_retention_mode?: unknown; record_voice?: unknown };
  };
  conversation_config?: {
    agent?: {
      disable_first_message_interruptions?: unknown;
      prompt?: { llm?: unknown; backup_llm_config?: { preference?: unknown; order?: unknown } };
    };
    turn?: { transcribe_on_disabled_interruptions?: unknown };
  };
};

/** An account may accept a request and store other settings. The stored ones decide. */
function checkStored(stored: StoredAgent | null) {
  const privacy = stored?.platform_settings?.privacy;
  if (privacy?.zero_retention_mode !== true || privacy.record_voice !== false)
    throw new PhoneAgentError("retention");
  const agent = stored?.conversation_config?.agent;
  const backup = agent?.prompt?.backup_llm_config;
  // The very pair that was asked for, in that order. With no backup of ours the provider picks one.
  if (
    agent?.prompt?.llm !== MODEL ||
    backup?.preference !== "override" ||
    !Array.isArray(backup.order) ||
    backup.order.length !== BACKUP_MODELS.length ||
    !backup.order.every((model, index) => model === BACKUP_MODELS[index])
  )
    throw new PhoneAgentError("model");
  if (
    agent?.disable_first_message_interruptions !== true ||
    stored?.conversation_config?.turn?.transcribe_on_disabled_interruptions !== true
  )
    throw new PhoneAgentError("refused");
}

/** Asks for the address of a conversation, which also shows that the agent can be called. */
export async function phoneAddress(apiKey: string, agentId: string, signal: AbortSignal) {
  const signed = await elevenAgentRequest<{ signed_url?: unknown }>(
    apiKey,
    signedUrlPath(agentId),
    { step: "sign", signal },
  );
  return {
    url: conversationUrl(signed?.signed_url, agentId).href,
    expiresAt: Date.now() + ADDRESS_MS,
  };
}

export const elevenPhoneAgents: PhoneAgents = {
  nameOf,

  async create(request) {
    try {
      // Never cancelled: an agent whose id is unknown has to be removed by hand.
      const created = await elevenAgentRequest<{ agent_id?: unknown }>(
        request.apiKey,
        "/agents/create",
        { step: "create", signal: deadlineSignal(REQUEST_MS), body: phoneAgentConfig(request) },
      );
      const id = created?.agent_id;
      if (!isElevenAgentId(id)) throw new PhoneAgentError("unavailable", true);
      return id;
    } catch (error) {
      throw problem(error);
    }
  },

  async confirm({ apiKey, agentId }) {
    try {
      const [stored, address] = await Promise.all([
        elevenAgentRequest<StoredAgent>(apiKey, `/agents/${agentId}`, {
          step: "check",
          signal: deadlineSignal(REQUEST_MS),
        }),
        phoneAddress(apiKey, agentId, deadlineSignal(REQUEST_MS)),
      ]);
      checkStored(stored);
      return address;
    } catch (error) {
      throw problem(error);
    }
  },

  remove: ({ apiKey, agentId }) => removeElevenAgent(apiKey, agentId, deadlineSignal(REQUEST_MS)),
};
