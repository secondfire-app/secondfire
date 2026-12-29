import type { RealtimeVoiceTool } from "@secondfire/adapter-kit";

/** Why a provider would not set up the agent that speaks on a phone call. */
export type PhoneAgentProblem =
  | "retention"
  | "model"
  | "voice"
  | "key"
  | "credit"
  | "refused"
  | "unavailable";

export class PhoneAgentError extends Error {
  constructor(
    readonly problem: PhoneAgentProblem,
    /** The request may still have been carried out: its answer was lost. */
    readonly uncertain = false,
  ) {
    super(`The phone agent could not be prepared: ${problem}`);
    this.name = "PhoneAgentError";
  }
}

/** Marks an agent as ours. The proof is random, secret until it is sent, and used only once. */
export interface PhoneAgentIdentity {
  callId: string;
  proof: string;
  /** When making it began, in Unix milliseconds. */
  startedAt: number;
}

export interface PhoneAgentRequest extends PhoneAgentIdentity {
  apiKey: string;
  voiceId: string;
  /** ISO 639-1 code of the call's language. */
  language: string;
  tools: RealtimeVoiceTool[];
  maxSeconds: number;
}

/** A conversation address the provider has already agreed to. It is a credential. */
interface PhoneAgentAccess {
  url: string;
  /** Unix milliseconds. */
  expiresAt: number;
}

/**
 * For a provider whose phone calls speak through an agent stored in the account. The agent is
 * made before dialing, holds nothing about the call, and is removed when the call is over.
 */
export interface PhoneAgents {
  /** What a person looks for when an agent has to be removed by hand. */
  nameOf(callId: string): string;
  /** Resolves with the new agent's id. Nothing about it is confirmed yet. */
  create(request: PhoneAgentRequest): Promise<string>;
  /** Reads the stored agent back and checks its privacy, its model and that it can be called. */
  confirm(request: { apiKey: string; agentId: string }): Promise<PhoneAgentAccess>;
  /** Removes one agent by its id. `denied` when the key no longer opens the account. */
  remove(request: { apiKey: string; agentId: string }): Promise<"removed" | "denied" | "failed">;
  /** The agents that carry this proof, or why the account could not be read in full. */
  find(
    request: PhoneAgentIdentity & { apiKey: string },
  ): Promise<{ ids: string[] } | "denied" | "failed">;
}

export const spokenWords = (text: string): string[] =>
  text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Whether `text` holds every one of these phrases, whatever its punctuation. */
export function saysAll(text: string, phrases: string[]) {
  const plain = (words: string) => ` ${spokenWords(words).join(" ")} `;
  return phrases.every((phrase) => plain(text).includes(plain(phrase)));
}
