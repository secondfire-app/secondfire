import { createECDH } from "node:crypto";
import { getLogger } from "@secondfire/logging";
import type { PushSubscription } from "web-push";
import { createSafeRemoteFetch } from "../../../mcp/remote-mcp.js";
import { isEgressRefused } from "../../../network/network-address.js";

export function vapid(source: NodeJS.ProcessEnv) {
  const {
    WEB_PUSH_PUBLIC_KEY: publicKey,
    WEB_PUSH_PRIVATE_KEY: privateKey,
    WEB_PUSH_CONTACT: subject,
  } = source;
  if (!publicKey && !privateKey && !subject) return;
  if (
    !publicKey ||
    !privateKey ||
    !subject ||
    !URL.canParse(subject) ||
    !/^(?:mailto:[^\s@]+@[^\s@]+|https:\/\/[^\s]+)$/.test(subject)
  )
    return warnPush("configuration", "VAPID");
  try {
    const pair = createECDH("prime256v1");
    pair.setPrivateKey(Buffer.from(privateKey, "base64url"));
    if (pair.getPublicKey().toString("base64url") === publicKey)
      return { publicKey, privateKey, subject };
  } catch {
    return warnPush("configuration", "VAPID");
  }
  return warnPush("configuration", "VAPID");
}

export function warnPush(service: string, status: string | number): undefined {
  getLogger().warn("web push failed", { service, status });
  return undefined;
}

export function allowedEndpoint(value: string) {
  if (value.length > 2048 || !URL.canParse(value)) return false;
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    url.hash ||
    url.href !== value
  )
    return false;
  return (
    (url.hostname === "fcm.googleapis.com" && /^\/(?:fcm\/send|wp)\/.+/.test(url.pathname)) ||
    (url.hostname === "updates.push.services.mozilla.com" && url.pathname.startsWith("/wpush/")) ||
    (/^[a-z0-9-]+\.push\.apple\.com$/.test(url.hostname) && url.pathname !== "/") ||
    (/^(?:[a-z0-9-]+\.)*notify\.windows\.com$/.test(url.hostname) && url.pathname.startsWith("/w/"))
  );
}

export async function postPush(
  subscription: PushSubscription,
  keys: NonNullable<ReturnType<typeof vapid>>,
  payload: {
    title: string;
    path: string;
    tag: string;
    badge?: number;
    silent: boolean;
    check?: string;
    closed?: string;
  },
  urgent: boolean,
  current: () => Promise<boolean>,
  request = createSafeRemoteFetch(undefined, undefined, { allowSafeRedirects: "manual" }),
  expires = Date.now() + (urgent ? 14400 : 3600) * 1000,
  timeout = 5000,
) {
  let service = "browser";
  try {
    if (!allowedEndpoint(subscription.endpoint)) return "failed";
    const host = new URL(subscription.endpoint).hostname;
    service = host.endsWith(".apple.com")
      ? "Apple"
      : host.endsWith(".mozilla.com")
        ? "Mozilla"
        : host === "fcm.googleapis.com"
          ? "Google"
          : "Microsoft";
    const { generateRequestDetails } = await import("web-push");
    if (!(await current())) return "skipped" as const;
    const TTL = Math.floor((expires - Date.now()) / 1000);
    if (TTL < 1) return "skipped" as const;
    const details = generateRequestDetails(subscription, JSON.stringify(payload), {
      vapidDetails: keys,
      TTL,
      urgency: urgent ? "high" : "normal",
      topic: payload.tag,
    });
    if (details.body.length > 4096) return "failed";
    const headers = Object.fromEntries(
      Object.entries(details.headers).map(([key, value]) => [key, String(value)]),
    );
    const signal = AbortSignal.timeout(timeout);
    const response = await Promise.race([
      request(subscription.endpoint, {
        method: "POST",
        headers,
        body: new Uint8Array(details.body),
        signal,
        redirect: "manual",
      }),
      new Promise<never>((_, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason), { once: true }),
      ),
    ]);
    void response.body?.cancel().catch(() => undefined);
    if (response.ok) return "sent" as const;
    warnPush(service, response.status);
    if (response.status === 404 || response.status === 410) return "gone" as const;
    if (response.status === 429 || response.status >= 500 || response.status === 408) {
      const raw = response.headers.get("retry-after");
      const at = raw && !/^\d+$/.test(raw) ? Date.parse(raw) : Date.now() + Number(raw) * 1000;
      return { retryAt: Number.isFinite(at) ? at : 0 };
    }
    return "failed" as const;
  } catch (error) {
    warnPush(service, "transport");
    if (isEgressRefused(error)) return "failed" as const;
    return { retryAt: 0 };
  } finally {
    void request.close().catch(() => undefined);
  }
}
