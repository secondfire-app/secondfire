import { createECDH } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { PushSubscription } from "web-push";
import { createSafeRemoteFetch } from "../../../mcp/remote-mcp.js";

export function vapid(source: NodeJS.ProcessEnv) {
  const {
    WEB_PUSH_PUBLIC_KEY: publicKey,
    WEB_PUSH_PRIVATE_KEY: privateKey,
    WEB_PUSH_CONTACT: subject,
  } = source;
  if (
    !publicKey ||
    !privateKey ||
    !subject ||
    !/^(?:mailto:[^\s@]+@[^\s@]+|https:\/\/[^\s]+)$/.test(subject)
  )
    return;
  try {
    const pair = createECDH("prime256v1");
    pair.setPrivateKey(Buffer.from(privateKey, "base64url"));
    if (pair.getPublicKey().toString("base64url") === publicKey)
      return { publicKey, privateKey, subject };
  } catch {
    return;
  }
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
    (url.hostname === "fcm.googleapis.com" && url.pathname.startsWith("/fcm/send/")) ||
    (url.hostname === "updates.push.services.mozilla.com" && url.pathname.startsWith("/wpush/")) ||
    (url.hostname === "web.push.apple.com" && url.pathname !== "/") ||
    (/^(?:[a-z0-9-]+\.)*notify\.windows\.com$/.test(url.hostname) && url.pathname.startsWith("/w/"))
  );
}

export async function postPush(
  subscription: PushSubscription,
  keys: NonNullable<ReturnType<typeof vapid>>,
  payload: { title: string; path: string; tag: string; badge?: number; silent: boolean },
  urgent: boolean,
  current: () => Promise<boolean>,
  request = createSafeRemoteFetch(undefined, undefined, { allowSafeRedirects: "manual" }),
) {
  try {
    if (!allowedEndpoint(subscription.endpoint)) return "failed";
    const { generateRequestDetails } = await import("web-push");
    const details = generateRequestDetails(subscription, JSON.stringify(payload), {
      vapidDetails: keys,
      TTL: urgent ? 20 : 60,
      urgency: urgent ? "high" : "normal",
      topic: payload.tag,
    });
    if (details.body.length > 4096) return "failed";
    const headers = Object.fromEntries(
      Object.entries(details.headers).map(([key, value]) => [key, String(value)]),
    );
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!(await current())) return "skipped";
      const response = await request(subscription.endpoint, {
        method: "POST",
        headers,
        body: new Uint8Array(details.body),
        signal: AbortSignal.timeout(5000),
        redirect: "manual",
      });
      await response.body?.cancel();
      if (response.ok) return "sent";
      if (response.status === 404 || response.status === 410) return "gone";
      if (attempt || (response.status !== 429 && response.status < 500)) break;
      const seconds = Number(response.headers.get("retry-after") ?? "1");
      if (!Number.isFinite(seconds) || seconds < 0 || seconds > 2) break;
      await delay(seconds * 1000);
    }
    return "failed";
  } catch {
    // Transport errors can include the endpoint. A timeout may already have delivered.
    return "failed";
  } finally {
    await request.close().catch(() => undefined);
  }
}
