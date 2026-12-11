import { ClientError } from "@rakazo/core";
import * as z from "zod";
import { memoryHttpRequest } from "../../../memory/memory-http.js";
import {
  classifyLocalServiceSettings,
  fetchLocalService,
  localServiceTrust,
  parseServiceBaseUrl,
  pinLocalServiceHost,
} from "../../../network/local-service-endpoint.js";

export type ArkbrainEndpoint = { base_url: string; settings: { endpointTrust?: string } };

export class ArkbrainRequestError extends Error {
  constructor(
    readonly status?: number,
    readonly retryAfterMs?: number,
    readonly code?: string,
  ) {
    super(status === undefined ? "Arkbrain is unavailable" : `Arkbrain returned HTTP ${status}`);
  }
}

function httpsUrl(value: string) {
  try {
    const url = parseServiceBaseUrl(value);
    if (url.protocol === "https:" && url.pathname === "/") return url.origin;
  } catch {
    // All invalid addresses get the same message without including the submitted value.
  }
  throw new ClientError("BAD_REQUEST", "Enter an HTTPS origin for Arkbrain.");
}

export async function classifyArkbrainEndpoint(value: string): Promise<ArkbrainEndpoint> {
  const base_url = httpsUrl(value);
  const settings = await classifyLocalServiceSettings({ mode: "local", baseUrl: base_url });
  return { base_url, settings: { endpointTrust: settings.endpointTrust } };
}

export async function arkbrainClient(
  endpoint: ArkbrainEndpoint,
  key: string,
  signal?: AbortSignal,
  limits: { timeoutMs: number; maxResponseBytes?: number } = { timeoutMs: 8_000 },
) {
  const baseUrl = httpsUrl(endpoint.base_url);
  const trust = localServiceTrust({ endpointTrust: endpoint.settings.endpointTrust ?? "" });
  const pin = await pinLocalServiceHost(baseUrl, {
    trust,
    allowPrivateEndpoint: process.env.MCP_ALLOW_PRIVATE_ENDPOINT === "true",
  });
  return async <T>(
    method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
    path: string,
    schema: z.ZodType<T>,
    body?: unknown,
  ): Promise<T> => {
    const result = await memoryHttpRequest({
      url: baseUrl + path,
      method,
      apiKey: key,
      body,
      signal,
      ...limits,
      service: "Arkbrain",
      readJson: true,
      readErrorCode: true,
      fetch: (url, init) => fetchLocalService({ baseUrl, ...pin }, url, init),
    });
    if (!result.ok)
      throw new ArkbrainRequestError(
        result.status,
        result.status === undefined ? undefined : result.retryAfterMs,
        result.status === undefined ? undefined : result.errorCode,
      );
    const parsed = schema.safeParse(result.data);
    if (!parsed.success) throw new ArkbrainRequestError();
    return parsed.data;
  };
}

export type ArkbrainClient = Awaited<ReturnType<typeof arkbrainClient>>;

export const arkbrainTenant = z.object({ tenant_id: z.uuid(), enclave_allowed: z.boolean() });
export const arkbrainKey = z.object({ key: z.string().min(1) });
