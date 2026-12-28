import { t } from "@lingui/core/macro";
import type { ApprovalRuleChoice } from "@secondfire/core";

/** The name of a Mac read in the settings, the same one its approval card uses. */
export function macReadName(tool: string): string | undefined {
  switch (tool.trim().toLowerCase()) {
    case "read_mac_messages":
      return t({ message: "Read Mac messages", context: "Mac reads confirmation" });
    case "search_mac_mail":
      return t({ message: "Search Mac mail", context: "Mac reads confirmation" });
    case "read_mac_mail":
      return t({ message: "Read Mac mail", context: "Mac reads confirmation" });
  }
}

/** The rule picker lists tools by name, so a renamed one moves to its new place. */
export function nameMacReadChoices(choices: ApprovalRuleChoice[]): ApprovalRuleChoice[] {
  return choices
    .map((choice) => ({ ...choice, label: macReadName(choice.matchValue) ?? choice.label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}
