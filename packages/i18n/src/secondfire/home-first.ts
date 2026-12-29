import { t } from "@lingui/core/macro";
import type { Bot, HomeSources } from "@secondfire/contracts";
import { suggestedTrade } from "@secondfire/core";

/** When there is no opening question, these examples can replace the starter draft. */
export function firstJobIdeas(
  { name, description }: Pick<Bot, "name" | "description">,
  sources?: HomeSources,
) {
  if (suggestedTrade(name, description) === "price-tag") {
    return [
      sources?.mail
        ? t`Which quotes are waiting for a reply?`
        : t`Help me ask a customer for measurements`,
      t`What do you need for a quote?`,
    ];
  }
  return [t`What can you help me with?`, t`Help me make a checklist`];
}

/** Editable examples. No invented orders, addresses or calendar entries. */
export function firstJobDraft(
  { name, description }: Pick<Bot, "name" | "description">,
  sources?: HomeSources,
) {
  switch (suggestedTrade(name, description)) {
    case "price-tag":
      return t`Help me prepare a quote. Ask what you need and show me a draft.`;
    case "envelope":
      return sources?.mail
        ? t`Which emails from today do I need to answer myself?`
        : t`Help me write an email. Ask who it is for and what I want to say.`;
    case "calendar":
      return sources?.calendar
        ? t`Find a free hour for an appointment this week.`
        : t`Help me plan my week. Ask about my appointments first.`;
    case "calculator":
      return sources?.invoices
        ? t`Which invoices are due this week?`
        : sources?.mail
          ? t`Look in my emails for invoices due this week.`
          : t`Help me sort my invoices by due date. Ask for the details first.`;
    case "headset":
      return t`Help me draft a reply to someone asking about our opening hours.`;
    case "shopping-bag":
      return t`Help me compare prices. Ask me what I want to buy.`;
    default:
      return t`Help me plan my day. Ask what I need to do and put it in order.`;
  }
}
