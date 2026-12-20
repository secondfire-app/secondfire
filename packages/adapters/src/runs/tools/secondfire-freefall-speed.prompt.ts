import { isFreefallEnabled } from "@rakazo/core";

export function freefallWorkInstruction(tools: readonly { name: string }[]) {
  if (!isFreefallEnabled()) return "";
  const names = new Set(tools.map((tool) => tool.name));
  return [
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
