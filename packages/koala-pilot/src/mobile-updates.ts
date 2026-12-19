import { readFile } from "node:fs/promises";
import path from "node:path";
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

export type MobileUpdatesOptions = {
  /** Override `KOALA_MOBILE_UPDATES_DIR` (primarily for tests). */
  rootDir?: string;
};

/**
 * Serves pre-signed Expo Updates v1 manifests from disk without holding a private key.
 * Static bundles and assets referenced by the manifest are served separately under `/downloads/mobile/*`.
 */
export function mountPilotMobileUpdates(app: Hono, options: MobileUpdatesOptions = {}): void {
  app.get(MOBILE_UPDATES_MANIFEST_PATH, async (c) => {
    const rootDir = (options.rootDir ?? process.env.KOALA_MOBILE_UPDATES_DIR ?? "").trim();
    if (!rootDir) {
      return c.json(
        { error: "Mobile updates are not configured." },
        404,
        { "cache-control": "no-store" },
      );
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
    try {
      const parsed = JSON.parse(pointerRaw) as { release?: unknown };
      if (typeof parsed.release === "string") release = parsed.release.trim();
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

    const manifestPath = resolveInside(releaseDir, "manifest.json");
    const signaturePath = resolveInside(releaseDir, "manifest.sig");
    if (!manifestPath || !signaturePath) {
      return c.json({ error: "Invalid update pointer." }, 500, protocolHeaders());
    }

    let manifestBytes: Buffer;
    let signature: string;
    try {
      const [rawManifest, rawSignature] = await Promise.all([
        readFile(manifestPath),
        readFile(signaturePath, "utf8"),
      ]);
      manifestBytes = rawManifest;
      signature = rawSignature.trim();
    } catch (error) {
      if (isEnoent(error)) {
        return c.json({ error: "Mobile update release is incomplete." }, 500, protocolHeaders());
      }
      throw error;
    }

    if (manifestBytes.length === 0 || !signature) {
      return c.json({ error: "Mobile update release is incomplete." }, 500, protocolHeaders());
    }

    return new Response(new Uint8Array(manifestBytes), {
      status: 200,
      headers: protocolHeaders({
        "content-type": "application/expo+json; charset=utf-8",
        "expo-signature": signature,
      }),
    });
  });
}
