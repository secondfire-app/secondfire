import { t } from "@lingui/core/macro";
import type { SecondfireFreefallActionKind } from "@rakazo/contracts";

/** Human-readable label for each Freefall standing-approval action kind. */
export function freefallActionLabel(actionKind: SecondfireFreefallActionKind): string {
  switch (actionKind) {
    case "shell":
      return t({ message: "Run commands", context: "computer command preview" });
    case "write_file":
      return t({ message: "Write files", context: "computer command preview" });
    case "computer_act":
      return t({ message: "Control the screen", context: "computer command preview" });
    case "open_path":
      return t({ message: "Open files and links", context: "computer command preview" });
    case "launch_app":
      return t({ message: "Open apps", context: "computer command preview" });
    case "browser_navigate":
      return t({ message: "Open web pages", context: "computer command preview" });
    case "browser_act":
      return t({ message: "Use the browser", context: "computer command preview" });
    case "render_plot":
      return t({ message: "Create charts", context: "computer command preview" });
  }
}

export function freefallAlwaysLabel(site?: string): string {
  return site
    ? t({ message: "Always allow on this site", context: "computer command preview" })
    : t({ message: "Always allow", context: "computer command preview" });
}

export function temporaryLabel(target: string) {
  return target === "browser"
    ? t({ message: "Allow browser launch for 10 minutes", context: "computer command preview" })
    : t({ message: "Allow clicks here for 10 minutes", context: "computer command preview" });
}

// Keep the wire list compatible with clients that only know allow/always/deny.
export function temporaryActions(
  actions: { id: string; label: string; outcome?: "created" | "cancelled" }[] | undefined,
  target?: string,
) {
  if (!target || !actions) return actions;
  return actions.flatMap((a) =>
    a.id === "always" ? [{ id: "ten_minutes", label: temporaryLabel(target) }, a] : [a],
  );
}

export function remainingTime(expiresAt: string, now: number) {
  const seconds = Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function stopPermissionLabel() {
  return t({ message: "Stop permission", context: "computer command preview" });
}

export function launchBrowserLabel() {
  return t({ message: "Launch browser", context: "computer command preview" });
}
