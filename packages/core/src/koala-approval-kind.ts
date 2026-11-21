import { BUILTIN_TOOL_NAMES } from "@rakazo/contracts";

const BUILTINS: ReadonlySet<string> = new Set(BUILTIN_TOOL_NAMES);

/**
 * Koala fork, caso dell'owner d991b41d (21/11/2026): every confirmation card offers «Solo questa
 * volta», «Sempre per <il bersaglio>» and «Sempre per questo tipo di azione». The two «Sempre»
 * are the rules Koala already has (action_approval_rules, effect always_allow): the target is a
 * site or a tool, the kind is a category (every read of a web page) or a connector (every action
 * of that app). A dangerous action offers only «Solo questa volta», with the reason on the card.
 */
export const KOALA_WEB_READ_CATEGORY = "web_read";
/** The answer of «Sempre per questo tipo di azione». */
export const KOALA_ALWAYS_KIND = "always_kind";

export type KoalaKindRule = { matchKind: "category" | "connector"; matchValue: string };

/** The kind of action a card's «Sempre per questo tipo di azione» allows, when it has one. */
export function koalaKindRuleFor(
  toolName: string,
  connectorKind: string | undefined,
): KoalaKindRule | undefined {
  if (toolName === "web_fetch")
    return { matchKind: "category", matchValue: KOALA_WEB_READ_CATEGORY };
  const slug = connectorKind?.trim().toLowerCase();
  if (!slug || BUILTINS.has(toolName) || BUILTINS.has(slug)) return undefined;
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(slug)) return undefined;
  return { matchKind: "connector", matchValue: slug };
}

/** A category rule for every read of a web page: web_fetch only, never a paid request. */
export function koalaCategoryMatches(category: string, toolName: string): boolean | undefined {
  if (category.toLowerCase() !== KOALA_WEB_READ_CATEGORY) return undefined;
  return toolName === "web_fetch";
}

/** Whether the person allowed every read of a web page. */
export function koalaRulesAllowWebReads(
  rules: ReadonlyArray<{ effect: string; matchKind: string; matchValue: string }>,
): boolean {
  return rules.some(
    (rule) =>
      rule.effect === "always_allow" &&
      rule.matchKind === "category" &&
      rule.matchValue.toLowerCase() === KOALA_WEB_READ_CATEGORY,
  );
}

/** Why a card offers only «Solo questa volta». The apps say it in the reader's language. */
export type KoalaOnceReason = "payment" | "irreversible" | "outside" | "email" | "scheduled";
