import { t } from "@lingui/core/macro";
import { ALLOW_ANY_SITE_ANSWER } from "@secondfire/contracts";
import { allowEverySiteLabel, alwaysAllowActionLabel } from "@secondfire/i18n/approval-action";
import { freefallAlwaysLabel } from "@secondfire/i18n/secondfire-freefall-actions"; // SECONDFIRE: command-lab

export type AskAction = {
  id: string;
  label: string;
  outcome?: "created" | "cancelled";
  lasts?: true; // SECONDFIRE: mac-reads
};

/**
 * The server's labels on the user's-computer approval, whose "allow" covers the whole space. Cards
 * from before it covered the space carry the older label.
 */
const ALLOW_IN_SPACE = new Set(["Allow in this space", "Allow for this chat"]);

export function allowsSpace(actions: AskAction[] | undefined): boolean {
  return actions?.some((action) => ALLOW_IN_SPACE.has(action.label)) ?? false;
}

export function askActionLabel(
  action: AskAction,
  {
    approval,
    site,
    computerProposal, // SECONDFIRE: command-lab
  }: { approval: boolean; site?: string; computerProposal?: boolean }, // SECONDFIRE: command-lab
): string {
  if (!approval) return action.label;
  if (action.lasts) return action.label; // SECONDFIRE: mac-reads
  // SECONDFIRE: command-lab
  if (computerProposal && action.id === "allow")
    return t({ message: "Confirm", context: "computer command preview" });
  if (computerProposal && action.id === "always") return freefallAlwaysLabel(site); // SECONDFIRE: command-lab
  if (computerProposal && action.id === "deny")
    return t({ message: "Stop", context: "computer command preview" });
  if (action.outcome === "created") return t`Create space`;
  if (action.outcome === "cancelled") return t`Cancel`;
  if (action.id === "allow" && ALLOW_IN_SPACE.has(action.label)) return t`Allow in this space`;
  // The server's label when approving makes the change itself, as replacing another bot's instructions.
  if (action.id === "allow" && action.label === "Apply now") return t`Apply now`;
  if (action.id === "allow") return t`Allow once`;
  if (action.id === "always") return alwaysAllowActionLabel(action.label, site);
  if (action.id === ALLOW_ANY_SITE_ANSWER) return allowEverySiteLabel();
  if (action.id === "deny") return t`Deny`;
  return action.label;
}
