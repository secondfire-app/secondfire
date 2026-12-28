import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { readSecondfireEnv } from "@secondfire/core";
import type { Hono } from "hono";

export const MOBILE_UPDATES_MANIFEST_PATH = "/api/mobile-updates/manifest";

const DEFAULT_CHANNEL = "pilot";
const SUPPORTED_PLATFORMS = new Set(["ios"]);
const SAFE_CHANNEL = /^[a-z0-9][a-z0-9-]{0,63}$/;
const SAFE_SEGMENT = /^[A-Za-z0-9._-]{1,128}$/;
const MAX_RUNTIME_VERSION_LENGTH = 64;

function isSafeSegment(value: string, maxLength = 128): boolean {
  return (
    value.length > 0 &&
    value.length <= maxLength &&
    value !== "." &&
    value !== ".." &&
    SAFE_SEGMENT.test(value)
  );
}

function resolveInside(rootDir: string, ...segments: string[]): string | null {
  const resolvedRoot = path.resolve(rootDir);
  const candidate = path.resolve(resolvedRoot, ...segments);
  const prefix = resolvedRoot.endsWith(path.sep) ? resolvedRoot : `${resolvedRoot}${path.sep}`;
  if (!candidate.startsWith(prefix)) return null;
  return candidate;
}

function isEnoent(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "ENOENT"
  );
}

function protocolHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    "expo-protocol-version": "1",
    "expo-sfv-version": "0",
    "cache-control": "private, max-age=0, no-store",
    ...extra,
  };
}

function buildMultipartDirectiveResponse(directiveBytes: Buffer, signature: string): Response {
  const boundary = `secondfire-${randomBytes(12).toString("hex")}`;
  const head = Buffer.from(
    [
      `--${boundary}`,
      'Content-Disposition: form-data; name="directive"',
      "Content-Type: application/json; charset=utf-8",
      `expo-signature: ${signature}`,
      "",
      "",
    ].join("\r\n"),
    "utf8",
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");
  const body = Buffer.concat([head, directiveBytes, tail]);
  return new Response(new Uint8Array(body), {
    status: 200,
    headers: protocolHeaders({
      "content-type": `multipart/mixed; boundary=${boundary}`,
    }),
  });
}

export type MobileUpdatesOptions = {
  /** Override `SECONDFIRE_MOBILE_UPDATES_DIR` (primarily for tests). */
  rootDir?: string;
};

/**
 * Serves pre-signed Expo Updates v1 manifests and rollback directives from disk without holding
 * a private key. Static bundles and assets referenced by the manifest are served separately
 * under `/downloads/mobile/*`.
 */
export function mountPilotMobileUpdates(app: Hono, options: MobileUpdatesOptions = {}): void {
  app.get(MOBILE_UPDATES_MANIFEST_PATH, async (c) => {
    const rootDir = (options.rootDir ?? readSecondfireEnv("MOBILE_UPDATES_DIR") ?? "").trim();
    if (!rootDir) {
      return c.json({ error: "Mobile updates are not configured." }, 404, {
        "cache-control": "no-store",
      });
    }

    const protocolVersion = c.req.header("expo-protocol-version")?.trim();
    if (protocolVersion && protocolVersion !== "1") {
      return c.json(
        { error: "Unsupported Expo Updates protocol version." },
        406,
        protocolHeaders(),
      );
    }

    const platform = c.req.header("expo-platform")?.trim().toLowerCase();
    if (!platform) {
      return c.json({ error: "Missing expo-platform header." }, 400, protocolHeaders());
    }
    if (!SUPPORTED_PLATFORMS.has(platform)) {
      return c.json({ error: "Unsupported platform." }, 404, protocolHeaders());
    }

    const runtimeVersion = c.req.header("expo-runtime-version")?.trim() ?? "";
    if (!isSafeSegment(runtimeVersion, MAX_RUNTIME_VERSION_LENGTH)) {
      return c.json({ error: "Invalid expo-runtime-version header." }, 400, protocolHeaders());
    }

    const channel =
      c.req.header("expo-channel-name")?.trim() ||
      c.req.header("expo-channel")?.trim() ||
      DEFAULT_CHANNEL;
    if (!SAFE_CHANNEL.test(channel)) {
      return c.json({ error: "Invalid expo-channel-name header." }, 400, protocolHeaders());
    }

    const runtimeDir = resolveInside(rootDir, channel, platform, runtimeVersion);
    if (!runtimeDir) {
      return c.json({ error: "Invalid update target." }, 400, protocolHeaders());
    }

    const pointerPath = resolveInside(runtimeDir, "current.json");
    if (!pointerPath) {
      return c.json({ error: "Invalid update target." }, 400, protocolHeaders());
    }

    let pointerRaw: string;
    try {
      pointerRaw = await readFile(pointerPath, "utf8");
    } catch (error) {
      if (isEnoent(error)) {
        return new Response(null, { status: 204, headers: protocolHeaders() });
      }
      throw error;
    }

    let release: string | undefined;
    let isDirective = false;
    try {
      const parsed = JSON.parse(pointerRaw) as {
        release?: unknown;
        kind?: unknown;
        directive?: unknown;
      };
      if (typeof parsed.release === "string") release = parsed.release.trim();
      isDirective = parsed.kind === "directive" || parsed.directive === "rollBackToEmbedded";
    } catch {
      return c.json({ error: "Invalid update pointer." }, 500, protocolHeaders());
    }

    if (!release || !isSafeSegment(release)) {
      return c.json({ error: "Invalid update pointer." }, 500, protocolHeaders());
    }

    const releaseDir = resolveInside(runtimeDir, release);
    if (!releaseDir) {
      return c.json({ error: "Invalid update pointer." }, 500, protocolHeaders());
    }

    const payloadFile = isDirective ? "directive.json" : "manifest.json";
    const signatureFile = isDirective ? "directive.sig" : "manifest.sig";
    const payloadPath = resolveInside(releaseDir, payloadFile);
    const signaturePath = resolveInside(releaseDir, signatureFile);
    if (!payloadPath || !signaturePath) {
      return c.json({ error: "Invalid update pointer." }, 500, protocolHeaders());
    }

    let payloadBytes: Buffer;
    let signature: string;
    try {
      const [rawPayload, rawSignature] = await Promise.all([
        readFile(payloadPath),
        readFile(signaturePath, "utf8"),
      ]);
      payloadBytes = rawPayload;
      signature = rawSignature.trim();
    } catch (error) {
      if (isEnoent(error)) {
        return c.json({ error: "Mobile update release is incomplete." }, 500, protocolHeaders());
      }
      throw error;
    }

    if (payloadBytes.length === 0 || !signature) {
      return c.json({ error: "Mobile update release is incomplete." }, 500, protocolHeaders());
    }

    if (isDirective) {
      return buildMultipartDirectiveResponse(payloadBytes, signature);
    }

    return new Response(new Uint8Array(payloadBytes), {
      status: 200,
      headers: protocolHeaders({
        "content-type": "application/expo+json; charset=utf-8",
        "expo-signature": signature,
      }),
    });
  });
}
