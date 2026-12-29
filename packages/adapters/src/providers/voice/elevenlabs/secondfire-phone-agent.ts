import type { RealtimeVoiceTool } from "@secondfire/adapter-kit";
import { deadlineSignal } from "@secondfire/core";
import { getLogger } from "@secondfire/logging";
import type { PhoneAgentRequest, PhoneAgents } from "../../../voice/secondfire-phone-agent.js";
import { PhoneAgentError } from "../../../voice/secondfire-phone-agent.js";
import { VoiceProviderRefusedError, voiceAccountIssue } from "../../../voice/voice-http.js";
import {
  deleteElevenAgent,
  ElevenAgentError,
  elevenAgentRequest,
  isElevenAgentId,
  isRetentionRefusal,
  refusalIssue,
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

/** How a person answers in Italian. None of it should stop the introduction they are asking for. */
const ITALIAN_ANSWERS = ["pronto", "salve", "buongiorno", "buonasera", "chi parla", "chi è"];
const ACKNOWLEDGEMENT_LANGUAGES = new Set(["it", "en"]);

type Property = {
  type?: string;
  description?: string;
  enum?: string[];
  anyOf?: unknown[];
};

/** ElevenLabs has no union of plain values, so such a value travels as text. */
export function flattenedTools(tools: readonly RealtimeVoiceTool[]) {
  return new Set(
    tools
      .filter((tool) => Object.values(propertiesOf(tool)).some((property) => property.anyOf))
      .map((tool) => tool.name),
  );
}

function propertiesOf(tool: RealtimeVoiceTool) {
  return (tool.parameters.properties ?? {}) as Record<string, Property>;
}

function clientTool(tool: RealtimeVoiceTool) {
  const properties = Object.entries(propertiesOf(tool)).map(([name, property]) => [
    name,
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

function phoneAgentName(callId: string) {
  return `Secondfire call ${callId}`;
}

export function phoneAgentConfig(request: PhoneAgentRequest) {
  const { language } = request;
  return {
    name: phoneAgentName(request.callId),
    platform_settings: {
      auth: { enable_auth: true },
      privacy: { zero_retention_mode: true, record_voice: false },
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
        prompt: {
          prompt: ELEVEN_PHONE_PLACEHOLDER,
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
        ...(ACKNOWLEDGEMENT_LANGUAGES.has(language) && {
          interruption_ignore_term_languages: [language],
          merge_with_default_ignore_terms: true,
        }),
        ...(language === "it" && { interruption_ignore_terms: ITALIAN_ANSWERS }),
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
          "client_error",
          "ping",
        ],
      },
    },
  };
}

function problem(error: unknown): PhoneAgentError {
  if (!(error instanceof ElevenAgentError)) return new PhoneAgentError("unavailable");
  const { status, payload, shown } = error;
  if (isRetentionRefusal(payload)) return new PhoneAgentError("retention");
  const { field, code } = refusalIssue((payload as { detail?: unknown } | null)?.detail);
  if (field === "voice_id" || code === "invalid_voice_id" || code === "voice_not_found")
    return new PhoneAgentError("voice");
  if (voiceAccountIssue(status, payload) === "VOICE_OUT_OF_CREDIT" || code === "quota_exceeded")
    return new PhoneAgentError("credit");
  const refused = shown instanceof VoiceProviderRefusedError && (status === 401 || status === 403);
  return new PhoneAgentError(refused ? "key" : "unavailable");
}

type StoredAgent = {
  platform_settings?: { privacy?: { zero_retention_mode?: unknown; record_voice?: unknown } };
};

type AgentList = {
  agents?: { agent_id?: unknown; name?: unknown }[];
  has_more?: unknown;
  next_cursor?: unknown;
};

async function agentsNamed(apiKey: string, name: string, signal: AbortSignal) {
  const ids: string[] = [];
  const query = new URLSearchParams({ search: name, page_size: "100" });
  for (let page = 0; page < 10; page++) {
    const list = await elevenAgentRequest<AgentList>(apiKey, `/agents?${query}`, {
      step: "list",
      signal,
    });
    for (const agent of list?.agents ?? [])
      if (agent.name === name && isElevenAgentId(agent.agent_id)) ids.push(agent.agent_id);
    if (!list?.has_more || typeof list.next_cursor !== "string") break;
    query.set("cursor", list.next_cursor);
  }
  return ids;
}

export const elevenPhoneAgents: PhoneAgents = {
  async create(request) {
    const { apiKey } = request;
    try {
      // Never cancelled: an agent whose id is unknown takes longer to remove.
      const created = await elevenAgentRequest<{ agent_id?: unknown }>(apiKey, "/agents/create", {
        step: "create",
        signal: deadlineSignal(REQUEST_MS),
        body: phoneAgentConfig(request),
      });
      const id = created?.agent_id;
      if (!isElevenAgentId(id)) throw new PhoneAgentError("unavailable");
      try {
        // An account may accept the request and store other settings. The stored ones decide.
        const stored = await elevenAgentRequest<StoredAgent>(apiKey, `/agents/${id}`, {
          step: "check",
          signal: deadlineSignal(REQUEST_MS),
        });
        const privacy = stored?.platform_settings?.privacy;
        if (privacy?.zero_retention_mode !== true || privacy.record_voice !== false)
          throw new PhoneAgentError("retention");
      } catch (error) {
        await deleteElevenAgent(apiKey, id, deadlineSignal(REQUEST_MS));
        throw error;
      }
      return id;
    } catch (error) {
      throw error instanceof PhoneAgentError ? error : problem(error);
    }
  },

  async remove({ apiKey, callId, agentId }) {
    const signal = deadlineSignal(REQUEST_MS);
    try {
      const ids = agentId ? [agentId] : await agentsNamed(apiKey, phoneAgentName(callId), signal);
      const removed = await Promise.all(ids.map((id) => deleteElevenAgent(apiKey, id, signal)));
      return removed.every(Boolean);
    } catch (error) {
      getLogger().warn("Could not list the voice agents of a call", { error: problem(error) });
      return false;
    }
  },
};
