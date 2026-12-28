import { retry } from "@secondfire/core";
import { Agent } from "undici";
import * as z from "zod";
import { memoryHttpRequest } from "../../../memory/memory-http.js";
import {
  fetchLocalService,
  localServiceTrust,
  releaseTransportWithBody,
} from "../../../network/local-service-endpoint.js";
import { dispatcherFetch } from "../../../network/undici-fetch.js";
import type { ArkbrainEndpoint } from "./secondfire-arkbrain-endpoint.js";
import {
  assertAllowedArkbrainSocket,
  pinArkbrainEndpoint,
} from "./secondfire-arkbrain-endpoint.js";

export { type ArkbrainEndpoint, classifyArkbrainEndpoint } from "./secondfire-arkbrain-endpoint.js";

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

export async function arkbrainClient(
  endpoint: ArkbrainEndpoint,
  key: string,
  signal?: AbortSignal,
  limits: { maxResponseBytes?: number } = {},
) {
  const { baseUrl, socketPath, pin } = await pinArkbrainEndpoint(endpoint.base_url, {
    trust: localServiceTrust({ endpointTrust: endpoint.settings.endpointTrust ?? "" }),
    signal,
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
        if (socketPath) await assertAllowedArkbrainSocket(socketPath);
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
