import { isLoopbackAddress, normalizeHost } from "@rakazo/contracts";
import { ClientError, retry } from "@rakazo/core";
import { Agent } from "undici";
import * as z from "zod";
import { memoryHttpRequest } from "../../../memory/memory-http.js";
import {
  classifyLocalServiceSettings,
  fetchLocalService,
  localServiceTrust,
  parseServiceBaseUrl,
  pinLocalServiceHost,
  releaseTransportWithBody,
} from "../../../network/local-service-endpoint.js";
import { dispatcherFetch } from "../../../network/undici-fetch.js";

export type ArkbrainEndpoint = { base_url: string; settings: { endpointTrust?: string } };

export class ArkbrainRequestError extends Error {
  constructor(
    readonly status?: number,
    readonly retryAfterMs?: number,
    readonly code?: string,
    readonly changed?: string[],
  ) {
    super(status === undefined ? "Arkbrain is unavailable" : `Arkbrain returned HTTP ${status}`);
  }
}

class ArkbrainRetryableError extends ArkbrainRequestError {
  constructor(
    code: string,
    override readonly retryAfterMs: number,
  ) {
    super(503, retryAfterMs, code);
  }
}

function arkbrainOrigin(value: string) {
  try {
    if (value.startsWith("http+unix://")) {
      const url = new URL(value);
      const socketPath = decodeURIComponent(url.hostname);
      if (
        socketPath.startsWith("/") &&
        !socketPath.includes("\0") &&
        !url.username &&
        !url.password &&
        !url.port &&
        (url.pathname === "" || url.pathname === "/") &&
        !url.href.includes("?") &&
        !url.href.includes("#")
      )
        return { baseUrl: "http://localhost", socketPath };
    } else {
      const url = parseServiceBaseUrl(value);
      if (url.pathname === "/") {
        if (url.protocol === "https:") return { baseUrl: url.origin };
        if (url.hostname === "localhost") url.hostname = "127.0.0.1";
        if (isLoopbackAddress(normalizeHost(url.hostname))) return { baseUrl: url.origin };
      }
    }
  } catch {
    // All invalid addresses get the same message without including the submitted value.
  }
  throw new ClientError(
    "BAD_REQUEST",
    "Enter an HTTPS origin, a loopback HTTP origin, or a Unix socket for Arkbrain.",
  );
}

export async function classifyArkbrainEndpoint(value: string): Promise<ArkbrainEndpoint> {
  const { baseUrl, socketPath } = arkbrainOrigin(value);
  if (socketPath)
    return { base_url: `http+unix://${encodeURIComponent(socketPath)}`, settings: {} };
  const settings = await classifyLocalServiceSettings({ mode: "local", baseUrl });
  return { base_url: baseUrl, settings: { endpointTrust: settings.endpointTrust } };
}

export async function arkbrainClient(
  endpoint: ArkbrainEndpoint,
  key: string,
  signal?: AbortSignal,
  limits: { maxResponseBytes?: number } = {},
) {
  const { baseUrl, socketPath } = arkbrainOrigin(endpoint.base_url);
  const allowPrivateEndpoint = process.env.MCP_ALLOW_PRIVATE_ENDPOINT === "true";
  if (socketPath && !allowPrivateEndpoint)
    throw new ClientError(
      "BAD_REQUEST",
      "Local memory connections must be enabled by the operator.",
    );
  const trust = localServiceTrust({ endpointTrust: endpoint.settings.endpointTrust ?? "" });
  const pin = socketPath
    ? undefined
    : await pinLocalServiceHost(baseUrl, {
        trust,
        allowPrivateEndpoint,
      });
  return <T>(
    method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
    path: string,
    schema: z.ZodType<T>,
    body?: unknown,
  ): Promise<T> =>
    retry(
      async () => {
        signal?.throwIfAborted();
        const result = await memoryHttpRequest({
          url: baseUrl + path,
          method,
          apiKey: key,
          body,
          signal,
          ...limits,
          timeoutMs:
            method === "GET" && /^\/v1\/admin\/people\/[^/]+\/export(?:\?|$)/.test(path)
              ? 120_000
              : 15_000,
          service: "Arkbrain",
          readJson: true,
          readErrorCode: true,
          fetch: async (url, init) => {
            if (!socketPath) return fetchLocalService({ baseUrl, ...pin }, url, init);
            const agent = new Agent({ connect: { socketPath } });
            try {
              return releaseTransportWithBody(
                await dispatcherFetch(url, { ...init, dispatcher: agent } as RequestInit),
                () => agent.close(),
              );
            } catch (error) {
              void agent.destroy();
              throw error;
            }
          },
        });
        if (!result.ok) {
          if (result.status === undefined) throw new ArkbrainRequestError();
          const { status, errorCode, retryAfterMs, changed } = result;
          if (status === 503 && errorCode === "tenant_busy")
            throw new ArkbrainRetryableError(errorCode, retryAfterMs ?? 10_000);
          if (status === 503 && errorCode === "unavailable" && path === "/v1/events/purge")
            throw new ArkbrainRetryableError(errorCode, retryAfterMs ?? 500);
          throw new ArkbrainRequestError(status, retryAfterMs, errorCode, changed);
        }
        const parsed = schema.safeParse(result.data);
        if (!parsed.success) throw new ArkbrainRequestError();
        return parsed.data;
      },
      {
        attempts: 3,
        signal,
        retryable: (error) => error instanceof ArkbrainRetryableError,
        delayMs: (_, error) => (error instanceof ArkbrainRetryableError ? error.retryAfterMs : 0),
      },
    );
}

export type ArkbrainClient = Awaited<ReturnType<typeof arkbrainClient>>;

export const arkbrainTenant = z.object({ tenant_id: z.uuid(), enclave_allowed: z.boolean() });
export const arkbrainKey = z.object({ key: z.string().min(1) });
