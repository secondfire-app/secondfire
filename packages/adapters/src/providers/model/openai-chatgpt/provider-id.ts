/** ChatGPT plan use through OpenAI's documented sign-in for other apps. */
export const OPENAI_CHATGPT_PROVIDER_ID = "openai-chatgpt";

/**
 * Names this installation to a model service that tells the hosts of one app apart. It is not a
 * secret, and it stays the same for the API, the worker and every later sign-in.
 */
export const MODEL_SIGN_IN_HOST_ID_ENV = "SECONDFIRE_MODEL_SIGN_IN_HOST_ID";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** The configured host id in the form OpenAI accepts, or undefined when unset or malformed. */
export function modelSignInHostId(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const uuid = env[MODEL_SIGN_IN_HOST_ID_ENV]
    ?.trim()
    .toLowerCase()
    .replace(/^urn:uuid:/, "");
  return uuid && UUID_V4.test(uuid) ? `urn:uuid:${uuid}` : undefined;
}

/** A provider that needs a host id stays off until whoever runs the installation sets one. */
export function modelProviderConfigured(provider: string): boolean {
  return provider !== OPENAI_CHATGPT_PROVIDER_ID || modelSignInHostId() !== undefined;
}

/** ChatGPT sign-ins, whose accounts each list the models they can call. */
export const CHATGPT_SIGN_IN_PROVIDERS = ["openai-codex", OPENAI_CHATGPT_PROVIDER_ID] as const;

export function isChatGptSignInProvider(provider: string): boolean {
  return (CHATGPT_SIGN_IN_PROVIDERS as readonly string[]).includes(provider);
}
