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

export function freefallExternalReadLabel(): string {
  return t({
    message: "Always allow is unavailable after the bot reads external content",
    context: "computer command preview",
  });
}
