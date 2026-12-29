import { deadlineSignal, isTimeoutError, readResponseWithin } from "@secondfire/core";
import { bestEffort } from "@secondfire/logging";

const MODELS_URL = "https://api.openai.com/v1/models";
const TIMEOUT_MS = 12_000;
const MAX_BYTES = 1024 * 1024;
const MAX_MODELS = 512;
const SLUG = /^[\x21-\x7e]{1,256}$/;

type AccountModel = {
  slug: string;
  reasoningEfforts: string[];
  supportsFastTier: boolean;
};

type AccountModels =
  | { status: "ok"; models: AccountModel[] }
  | {
      status: "error";
      reason: "transport" | "timeout" | "http" | "malformed";
      httpStatus?: number;
      denied?: boolean;
    };

/** The models this account can call, read with the same access its requests use. */
export async function fetchChatGptPlanModels(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
  options?: { waitMs?: number; signal?: AbortSignal },
): Promise<AccountModels> {
  let response: Response;
  try {
    response = await fetchImpl(MODELS_URL, {
      headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" },
      redirect: "error",
      signal: deadlineSignal(options?.waitMs ?? TIMEOUT_MS, options?.signal),
    });
  } catch (error) {
    return { status: "error", reason: isTimeoutError(error) ? "timeout" : "transport" };
  }
  if (!response.ok) {
    await bestEffort("cancel ChatGPT model list", response.body?.cancel());
    const denied =
      response.status === 402 ||
      (response.status === 403 && /\bjson\b/i.test(response.headers.get("content-type") ?? ""));
    return {
      status: "error",
      reason: "http",
      httpStatus: response.status,
      ...(denied ? { denied } : {}),
    };
  }
  try {
    const bytes = await readResponseWithin(response, {
      maxBytes: MAX_BYTES,
      tooLargeMessage: "ChatGPT model list is too large",
    });
    const models = listedModels(JSON.parse(new TextDecoder().decode(bytes)));
    if (models) return { status: "ok", models };
  } catch {
    // Reported as malformed below.
  }
  return { status: "error", reason: "malformed" };
}

function listedModels(payload: unknown): AccountModel[] | undefined {
  const entries = (payload as { models?: unknown } | null)?.models;
  if (!Array.isArray(entries) || entries.length > MAX_MODELS) return undefined;
  const models: AccountModel[] = [];
  for (const entry of entries as ({ slug?: unknown; visibility?: unknown } | null)[]) {
    if (typeof entry?.slug !== "string" || !SLUG.test(entry.slug)) return undefined;
    // Only the documented fields are read; each model's card supplies the rest.
    if (entry.visibility === "list")
      models.push({ slug: entry.slug, reasoningEfforts: [], supportsFastTier: false });
  }
  return models;
}
