import { VoiceProviderUnavailableError } from "@secondfire/adapters";
import { isNetworkFailure, VOICE_NOT_SENT } from "@secondfire/core";
import { enrichLogContext, getLogContext } from "@secondfire/logging";

/** Node and undici name a failed connection with codes like these; anything else could be text. */
const CAUSE_CODE = /^[A-Z][A-Z0-9_]{2,40}$/;

/** A request to the voice service in a call is one a person is waiting on, in silence. */
export function noteVoiceRequest(body: { callId?: unknown }): void {
  enrichLogContext({ "voice.in_call": typeof body.callId === "string", "voice.sent": false });
}

/** From here on the request may cost money, whatever becomes of it. */
export function noteVoiceSending(): void {
  enrichLogContext({ "voice.sent": true });
}

/** The code of a failure the app may ask again about: the paid service was never asked. */
export function notSentCode(): { code?: string } {
  return getLogContext()["voice.sent"] === false ? { code: VOICE_NOT_SENT } : {};
}

export function noteVoiceProvider(provider: string): void {
  enrichLogContext({ "voice.provider": provider });
}

/**
 * What a bare 502 leaves out, on the request's own log line, which has its status and duration:
 * whether the app had given up, the kind of error and the network's code. Never its message.
 */
export function noteVoiceFailure(error: unknown, clientGone: boolean): void {
  enrichLogContext({
    "voice.failure": clientGone ? "client_gone" : error instanceof Error ? error.name : "unknown",
    "voice.cause": causeCode(error),
  });
}

/** A provider the server cannot reach is an outage to wait out, like one that answers 5xx. */
export function unreachableProvider(error: unknown): VoiceProviderUnavailableError | undefined {
  return isNetworkFailure(error)
    ? new VoiceProviderUnavailableError(undefined, { cause: error })
    : undefined;
}

function causeCode(error: unknown): string | undefined {
  let current = error;
  for (let depth = 0; current instanceof Error && depth < 5; depth += 1) {
    const { code } = current as { code?: unknown };
    if (depth > 0 && typeof code === "string" && CAUSE_CODE.test(code)) return code;
    current = current.cause;
  }
  return undefined;
}
