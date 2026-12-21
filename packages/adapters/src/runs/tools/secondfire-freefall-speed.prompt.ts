import { isFreefallEnabled } from "@rakazo/core";
import { freefallAccess } from "@rakazo/db";
import { LOGIN_UNAVAILABLE } from "./freefall/secondfire-engine.prompt.js";

export function freefallWorkInstruction(
  tools: readonly { name: string }[],
  run?: { spaceId: string; userId: string; botId: string },
) {
  if (!isFreefallEnabled()) return "";
  const names = new Set(tools.map((tool) => tool.name));
  const target = run && freefallAccess.enrollment(run);
  return [
    target && !target.deviceId && names.has("browser_act")
      ? `For a saved sign-in use a single browser_act action {kind:"fill_secret",field:"login",secret:<saved name>,site:<HTTPS login page URL>}. Omit site to use the current page or assigned home. Do not navigate or fill fields separately. Never request values. If the saved item is unavailable or missing from your list, tell the user exactly “${LOGIN_UNAVAILABLE}”. Ask again only on a changed form. Stop on denial, expiry or uncertainty.`
      : "",
    names.has("shell")
      ? "Group independent read-only checks in one short, readable command that stops on the first failure or unexpected result. Stop before any write. Never combine unrelated actions to bypass approval."
      : "",
    names.has("computer_act")
      ? "Group predictable gestures until the first decision or write. Inspect the returned screen once. Stop on any unexpected result."
      : "",
    names.has("browser_act")
      ? "Use the page returned by the browser. Refresh only if missing, loading, stale or incomplete. Keep site-bound clicks separate."
      : "",
  ]
    .filter(Boolean)
    .join(" ");
}
