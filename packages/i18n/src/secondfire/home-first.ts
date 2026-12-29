import { t } from "@lingui/core/macro";
import type { Bot } from "@secondfire/contracts";
import { suggestedTrade } from "@secondfire/core";

/** When there is no opening question, these examples can replace the starter draft. */
export function firstJobIdeas({ name, description }: Pick<Bot, "name" | "description">) {
  if (suggestedTrade(name, description) === "price-tag") {
    return [t`Which quotes are waiting for a reply?`, t`What do you need for a quote?`];
  }
  return [t`What can you help me with?`, t`Help me make a checklist`];
}

/** Editable examples. No invented orders, addresses or calendar entries. */
export function firstJobDraft({ name, description }: Pick<Bot, "name" | "description">) {
  switch (suggestedTrade(name, description)) {
    case "price-tag":
      return t`Help me prepare a quote. Ask what you need and show me a draft.`;
    case "envelope":
      return t`Which emails from today do I need to answer myself?`;
    case "calendar":
      return t`Find a free hour for an appointment this week.`;
    case "calculator":
      return t`Which invoices are due this week?`;
    case "headset":
      return t`Help me draft a reply to someone asking about our opening hours.`;
    case "shopping-bag":
      return t`Help me compare prices. Ask me what I want to buy.`;
    default:
      return t`Help me plan my day. Ask what I need to do and put it in order.`;
  }
}
