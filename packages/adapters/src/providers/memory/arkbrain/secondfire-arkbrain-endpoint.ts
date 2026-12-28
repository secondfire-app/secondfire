import { lstat, realpath } from "node:fs/promises";
import { posix } from "node:path";
import { ipVersion, isLoopbackAddress, normalizeHost } from "@secondfire/contracts";
import { ClientError, readSecondfireEnv } from "@secondfire/core";
import type { LocalServiceTrust } from "../../../network/local-service-endpoint.js";
import {
  localServiceTrustSettings,
  parseServiceBaseUrl,
  pinLocalServiceHost,
} from "../../../network/local-service-endpoint.js";
import { egressRefused } from "../../../network/network-address.js";

export type ArkbrainEndpoint = { base_url: string; settings: { endpointTrust?: string } };

function arkbrainOrigin(value: string) {
  try {
    if (value.startsWith("http+unix://")) {
      const url = new URL(value);
      const socketPath = decodeURIComponent(url.hostname);
      if (
        posix.isAbsolute(socketPath) &&
        socketPath === posix.normalize(socketPath) &&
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
    // Do not include the submitted address in the error.
  }
  throw new ClientError(
    "BAD_REQUEST",
    "Enter an HTTPS origin, a loopback HTTP origin, or a Unix socket for Arkbrain.",
  );
}

function includesEndpoint(list: string | undefined, endpoint: string): boolean {
  return list?.split(",").some((entry) => entry.trim() === endpoint) ?? false;
}

function privateEndpointRequired(): ClientError {
  return new ClientError(
    "BAD_REQUEST",
    "Local memory connections must be enabled by the operator.",
  );
}

export async function assertAllowedArkbrainSocket(socketPath: string): Promise<void> {
  if (!includesEndpoint(readSecondfireEnv("ARKBRAIN_ALLOWED_SOCKETS"), socketPath)) {
    throw privateEndpointRequired();
  }
  const resolved = await realpath(socketPath).catch(() => undefined);
  const entry =
    resolved === socketPath ? await lstat(socketPath).catch(() => undefined) : undefined;
  if (!entry?.isSocket()) {
    throw new ClientError("BAD_REQUEST", "The Arkbrain socket must exist at its configured path.");
  }
}

export async function pinArkbrainEndpoint(
  value: string,
  options: { trust?: LocalServiceTrust; signal?: AbortSignal } = {},
) {
  const { baseUrl, socketPath } = arkbrainOrigin(value);
  if (socketPath) {
    await assertAllowedArkbrainSocket(socketPath);
    return { baseUrl, socketPath };
  }
  // Resolve and validate here. The Arkbrain allowlist gates use of the resulting pin.
  const pin = await pinLocalServiceHost(baseUrl, { ...options, allowPrivateEndpoint: true });
  if (pin.trust === "private") {
    const host = normalizeHost(new URL(baseUrl).hostname);
    // A DNS change cannot grant private access to a listed name.
    if (
      ipVersion(host) === 0 ||
      !includesEndpoint(readSecondfireEnv("ARKBRAIN_ALLOWED_PRIVATE_URLS"), baseUrl)
    ) {
      throw egressRefused(host, privateEndpointRequired());
    }
  }
  return { baseUrl, pin };
}

export async function classifyArkbrainEndpoint(value: string): Promise<ArkbrainEndpoint> {
  const { baseUrl, socketPath, pin } = await pinArkbrainEndpoint(value);
  if (socketPath) {
    return { base_url: `http+unix://${encodeURIComponent(socketPath)}`, settings: {} };
  }
  return { base_url: baseUrl, settings: localServiceTrustSettings(pin) };
}
