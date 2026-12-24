import type { KnownChatGptSignIn } from "../providers/model/openai-chatgpt/sign-in.js";
import { isChatGptPlanCredential } from "../providers/model/openai-chatgpt/sign-in.js";
import type { StoredModelSecret } from "./model-secret.js";

/** Kept on a connection whose sign-in ended, so the next one reuses its registration. */
export type SignInAgain = { signInAgain?: KnownChatGptSignIn };

export function parsedSignInAgain(value: unknown): SignInAgain {
  const { clientId, accountId } = (value ?? {}) as Partial<KnownChatGptSignIn>;
  return typeof clientId === "string" && typeof accountId === "string"
    ? { signInAgain: { clientId, accountId } }
    : {};
}

export function signInAgainOf(secret: StoredModelSecret): SignInAgain {
  if (secret.kind !== "oauth") return {};
  if (secret.reconnectRequired) return parsedSignInAgain(secret.signInAgain);
  return isChatGptPlanCredential(secret.credential) ? parsedSignInAgain(secret.credential) : {};
}
