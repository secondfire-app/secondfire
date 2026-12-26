import { readStoredString, writeStoredString } from "../preferences/stored-preference";
import { rpc } from "../query/rpc";
import { desktopBridge } from "./desktop";

const scope = "/web-push/";
const marker = "web-push-active";

export function usesWebPush() {
  return !desktopBridge() && readStoredString(marker) === "yes";
}

export function needsHome() {
  return (
    (/iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) &&
    !matchMedia("(display-mode: standalone)").matches &&
    !("standalone" in navigator && navigator.standalone)
  );
}

async function subscription() {
  const registration = await navigator.serviceWorker?.getRegistration(scope);
  if (registration?.scope !== new URL(scope, location.origin).href) return;
  return registration.pushManager.getSubscription();
}

export async function inspectPush() {
  if (
    desktopBridge() ||
    (!needsHome() &&
      (!window.isSecureContext ||
        !("PushManager" in window) ||
        !("Notification" in window) ||
        !navigator.serviceWorker))
  )
    return;
  const sub = needsHome() ? null : await subscription();
  const status = await rpc.notifications.webPush({ action: "status", endpoint: sub?.endpoint });
  // A new login must not inherit the previous login's subscription.
  if (sub && !status.active && usesWebPush()) await sub.unsubscribe();
  writeStoredString(marker, status.active ? "yes" : null);
  return status.publicKey ? status : undefined;
}

export async function changePush(action: "enable" | "disable" | "test", publicKey: string) {
  if (action === "enable") {
    if ((await Notification.requestPermission()) !== "granted") return inspectPush();
    const registration = await navigator.serviceWorker.register(`${scope}worker.js`, {
      scope,
      updateViaCache: "none",
    });
    const worker = registration.installing ?? registration.waiting;
    if (!registration.active && worker)
      await new Promise<void>((resolve, reject) => {
        const changed = () => {
          if (worker.state === "activated") resolve();
          else if (worker.state === "redundant") reject(new Error("Worker unavailable"));
          else return;
          worker.removeEventListener("statechange", changed);
        };
        worker.addEventListener("statechange", changed);
        changed();
      });
    const old = await registration.pushManager.getSubscription();
    if (old) await old.unsubscribe();
    const applicationServerKey = Uint8Array.from(
      atob(publicKey.replaceAll("-", "+").replaceAll("_", "/")),
      (c) => c.charCodeAt(0),
    );
    const sub = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey,
    });
    const { keys } = sub.toJSON();
    if (!keys?.p256dh || !keys.auth) throw new Error("Missing browser keys");
    const result = await rpc.notifications.webPush({
      action,
      endpoint: sub.endpoint,
      keys: { auth: keys.auth, p256dh: keys.p256dh },
    });
    writeStoredString(marker, result.active ? "yes" : null);
    return result;
  }
  const sub = await subscription();
  if (!sub) return inspectPush();
  const result = await rpc.notifications.webPush({ action, endpoint: sub.endpoint });
  writeStoredString(marker, result.active ? "yes" : null);
  if (action === "disable") await sub.unsubscribe();
  return result;
}

export function coveredByWebPush(payload: Record<string, unknown>) {
  return (
    payload.webPushCompletion === true ||
    (Array.isArray(payload.blocks) &&
      payload.blocks.some(
        (block) =>
          block?.status === "pending" &&
          ["ask", "tool_question", "mcp_approval"].includes(block.kind),
      ))
  );
}
