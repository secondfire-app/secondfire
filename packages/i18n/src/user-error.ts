import { ph, t } from "@lingui/core/macro";
import {
  COMPUTER_RUNNING_ERROR,
  CONNECTOR_AUTH_UNAVAILABLE,
  isVoiceAccountErrorCode,
  MCP_OAUTH_CLIENT_REQUIRED,
} from "@secondfire/contracts";
import type { CredentialField } from "@secondfire/core";
import {
  authErrorMessage,
  CALL_NOT_RINGING_ERROR,
  errorCode,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  MODEL_IMAGE_INPUT_ERROR,
  MODEL_IMAGE_INPUT_UNKNOWN,
  MODEL_IMAGE_INPUT_UNVERIFIED, // SECONDFIRE: auto-models
  userErrorMessage,
} from "@secondfire/core";
import { browserRefusal } from "./secondfire/browser-work.js"; // SECONDFIRE: browser-work
// SECONDFIRE: chat-send-queue
import { chatQueueErrorText } from "./secondfire/chat-send-queue.js";
// SECONDFIRE: bot-computer-defaults
import { computerChoiceErrorText } from "./secondfire/computer-defaults.js";
import { dashboardRefusalText } from "./secondfire/dashboard-refusals.js"; // SECONDFIRE: translations
import { dataLevelErrorText } from "./secondfire/data-levels.js"; // SECONDFIRE: data-levels
import { modelSignInErrorText } from "./secondfire/model-sign-in.js"; // SECONDFIRE: chatgpt-app-access
import { speechRetirementError } from "./secondfire/openai-retirement.js"; // SECONDFIRE: local-voice
import { passwordErrorText } from "./secondfire/password-error.js"; // SECONDFIRE: translations
import { pilotErrorText } from "./secondfire/pilot-error.js"; // SECONDFIRE: freefall-engine

import { voiceServiceErrorText } from "./secondfire/voice-errors.js"; // SECONDFIRE: local-voice

export { liveVoiceErrorText } from "./secondfire/voice-errors.js"; // SECONDFIRE: local-voice

/** Text for a failure: human messages pass through; network and implementation detail become copy. */
export function errorText(error: unknown, fallback = t`Something went wrong. Try again.`): string {
  const message =
    typeof error === "string"
      ? error
      : error && typeof error === "object" && "message" in error
        ? error.message
        : undefined;
  if (typeof message === "string" && message.trim() === MODEL_IMAGE_INPUT_ERROR)
    return t`This model cannot read images. Choose a model that supports images.`;
  if (typeof message === "string" && message.trim() === MODEL_IMAGE_INPUT_UNKNOWN)
    return t`Image input is not configured for this model.`;
  // SECONDFIRE: auto-models
  if (typeof message === "string" && message.trim() === MODEL_IMAGE_INPUT_UNVERIFIED)
    return t`We could not check whether this model reads images. Try again in a few minutes or choose another model.`;
  if (typeof message === "string" && message.trim() === CALL_NOT_RINGING_ERROR)
    return t`This call is no longer ringing.`;
  if (errorCode(error) === CONNECTOR_AUTH_UNAVAILABLE)
    return t`This app needs its own sign-in setup to connect.`;
  if (errorCode(error) === MCP_OAUTH_CLIENT_REQUIRED) return t`Needs an OAuth client ID`;
  if (errorCode(error) === COMPUTER_RUNNING_ERROR) return t`Stop the computer first.`;
  if (errorCode(error) === "INVALID_EMAIL") return credentialIssueText("email");
  // SECONDFIRE: bot-computer-defaults
  return (
    // SECONDFIRE: bot-computer-defaults
    computerChoiceErrorText(error) ??
    chatQueueErrorText(error) ?? // SECONDFIRE: chat-send-queue
    browserRefusal(message) ?? // SECONDFIRE: browser-work
    dashboardRefusalText(message) ?? // SECONDFIRE: translations
    dataLevelErrorText(error) ?? // SECONDFIRE: data-levels
    modelSignInErrorText(message) ?? // SECONDFIRE: chatgpt-app-access
    pilotErrorText(error) ?? // SECONDFIRE: freefall-engine
    speechRetirementError(message) ?? // SECONDFIRE: local-voice
    voiceServiceErrorText(message) ?? // SECONDFIRE: local-voice
    voiceAccountErrorText(error) ??
    userErrorMessage(error, { fallback, offline: t`Could not reach the server` })
  );
}

/** Text for an error or `/api/voice` body whose code says the voice account needs attention. */
export function voiceAccountErrorText(error: unknown): string | undefined {
  const code = errorCode(error);
  if (!isVoiceAccountErrorCode(code)) return undefined;
  return code === "VOICE_OUT_OF_CREDIT"
    ? t`Your voice provider is out of credit.`
    : t`Your voice provider key was rejected.`;
}

export function credentialIssueText(field: CredentialField): string {
  return field === "email" ? t`Enter a valid email` : t`Enter a password`;
}

/** Text for a failed auth client result or response body (`{ code, message }`). */
export function authErrorText(body: unknown, fallback: string): string {
  const code = errorCode(body);
  if (code === "SSO_UNAVAILABLE") return t`SSO is temporarily unavailable. Try again.`;
  if (code === "account_not_linked")
    return t`This email already has an account. Sign in the way you did before, then link this sign-in method in settings.`;
  if (code === "email_does_not_match") return t`Use an account with the same email address`;
  if (code === "ACCOUNT_DEACTIVATED") return t`This account is deactivated`;
  if (code === "REGISTRATION_CLOSED") return t`Registration is closed`;
  if (code === "EMAIL_NOT_ALLOWED") return t`Email is not allowed to register`;
  if (code === "EMAIL_NOT_AVAILABLE") return t`Email is not available`;
  if (code === "INVALID_EMAIL") return credentialIssueText("email");
  if (code === "EMAIL_VERIFICATION_REQUIRED" || code === "unable_to_link_account")
    return t`Email verification required`;
  if (code === "REAUTHENTICATION_REQUIRED") return t`Sign in again`;
  if (code === "PASSWORD_AUTH_DISABLED") return t`Password sign-in is turned off on this server`;
  if (code === "PASSWORD_COMPROMISED")
    return t`This password appeared in a data breach. Choose another.`;
  if (code === "PASSWORD_TOO_SHORT") {
    const min =
      body &&
      typeof body === "object" &&
      "minLength" in body &&
      typeof body.minLength === "number" &&
      Number.isInteger(body.minLength) &&
      body.minLength > 0
        ? body.minLength
        : MIN_PASSWORD_LENGTH;
    return t`Password must be at least ${ph({ min })} characters`;
  }
  if (code === "PASSWORD_TOO_LONG")
    return t`Password must be ${ph({ max: MAX_PASSWORD_LENGTH })} characters or fewer`;
  if (code === "EMAIL_DELETION_UNAVAILABLE") return t`Could not continue`;
  if (code === "INVALID_OTP") return t`Invalid code`;
  if (code === "OTP_EXPIRED" || code === "TOO_MANY_ATTEMPTS") return t`Request a new code`;
  const passwordError = passwordErrorText(body); // SECONDFIRE: translations
  if (passwordError) return passwordError; // SECONDFIRE: translations
  return authErrorMessage(body, {
    fallback,
    email: credentialIssueText("email"),
    password: credentialIssueText("password"),
  });
}
