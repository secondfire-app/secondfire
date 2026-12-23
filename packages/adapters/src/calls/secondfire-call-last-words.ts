import type { RealtimeVoiceEvent } from "@rakazo/adapter-kit";
import { isFarewell } from "@rakazo/core";
import { bestEffort } from "@rakazo/logging";
import { spokenWords } from "./secondfire-call-lines.js";

interface LastWordsHost {
  record(role: "user" | "bot", text: string): void;
  /** Hands words to the bot as a normal request. Missing on a call without a bot. */
  send?: (words: string) => Promise<unknown>;
}

/**
 * The caller's newest lines, held back from the chat until the model answers or hands them over.
 * If the call ends first, the bot gets them as a request. A model that delegates holds its own.
 */
export class LastWords {
  private lines: string[] = [];
  /** The caller began to speak and nothing has answered since. */
  private unanswered = false;

  constructor(private readonly host: LastWordsHost) {}

  follow({ type }: RealtimeVoiceEvent): void {
    if (type === "speech_started" || type === "party_speaking") this.unanswered = true;
    if (type === "audio" || type === "tool_call") this.answered();
  }

  transcript(role: "user" | "bot", { text, relayed }: { text: string; relayed?: boolean }): void {
    if (role === "user") this.lines.push(text);
    // A line can be transcribed after its answer began; then it only has to be recorded.
    if (role === "bot" || !this.unanswered) this.answered();
    if (role === "bot" && !relayed) this.host.record(role, text);
  }

  /** What the model reports while it closes, nobody answered. */
  closing(): void {
    this.unanswered = true;
  }

  /** What is still to be sent. After a Stop, words are only recorded. */
  take(stopped: boolean, delegations?: { takeUnanswered(): string }): string {
    if (stopped) this.answered();
    return stopped ? "" : (delegations?.takeUnanswered() ?? this.lines.splice(0).join(" "));
  }

  async send(words: string): Promise<void> {
    const { send } = this.host;
    const request = send && spokenWords(words).length > 0 && !isFarewell(words);
    if (request && (await bestEffort("live-voice.send-last-words", send(words)))) return;
    this.host.record("user", words);
  }

  private answered(): void {
    this.unanswered = false;
    for (const line of this.lines.splice(0)) this.host.record("user", line);
  }
}
