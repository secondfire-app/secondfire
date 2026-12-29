import type { RealtimeVoiceTool } from "@secondfire/adapter-kit";

/** Why a provider would not set up the agent that speaks on a phone call. */
export type PhoneAgentProblem = "retention" | "voice" | "key" | "credit" | "unavailable";

export class PhoneAgentError extends Error {
  constructor(readonly problem: PhoneAgentProblem) {
    super(`The phone agent could not be prepared: ${problem}`);
    this.name = "PhoneAgentError";
  }
}

export interface PhoneAgentRequest {
  apiKey: string;
  /** Names the agent, so one whose id was lost can still be found and removed. */
  callId: string;
  voiceId: string;
  /** ISO 639-1 code of the call's language. */
  language: string;
  tools: RealtimeVoiceTool[];
  maxSeconds: number;
}

/**
 * For a provider whose phone calls speak through an agent stored in the account. The agent is
 * made before dialing, holds nothing about the call, and is removed when the call is over.
 */
export interface PhoneAgents {
  /** Resolves with the agent's id once its privacy settings are confirmed. */
  create(request: PhoneAgentRequest): Promise<string>;
  /** Removes that agent, or without an id every agent made for the call. True when none is left. */
  remove(request: { apiKey: string; callId: string; agentId?: string }): Promise<boolean>;
}
