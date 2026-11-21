import type { KoalaKindRule, KoalaOnceReason } from "@rakazo/core";
import { koalaKindRuleFor } from "@rakazo/core";
import { koalaOutsideThisTurn } from "./koala-outside-this-turn.js";
import type { RunContext } from "./runs/assembly/run-context.js";

/**
 * Koala fork, caso dell'owner d991b41d (21/11/2026): every confirmation card offers «Solo questa
 * volta», «Sempre per <il bersaglio>» and, when the action has one, «Sempre per questo tipo di
 * azione». Payments, deletions, e-mails (Koala does not know which recipients are new) and every
 * action but a plain web read after outside content of this turn keep only «Solo questa volta»,
 * with the reason.
 */
const DELETES = /(^|[_-])(delete|remove|destroy|purge|erase|trash|archive)([_-]|$)/i;
const SENDS_EMAIL = /(^|[_-])send[_-]?(e-?)?mail|(^|[_-])(gmail|outlook)[_-].*send/i;

export async function koalaCardChoices(
  ctx: Pick<RunContext, "deps" | "run" | "runId" | "source" | "state" | "trust">,
  input: {
    name: string;
    connectorKind: string | undefined;
    asksEveryTime: boolean;
    paying: boolean;
    practiceEmail: boolean;
    scheduled: boolean;
    outsideByName: boolean;
  },
): Promise<{
  onceOnly: boolean;
  koalaOnceReason?: KoalaOnceReason;
  koalaKindRule?: KoalaKindRule;
}> {
  const reason: KoalaOnceReason | undefined = input.paying
    ? "payment"
    : input.practiceEmail || SENDS_EMAIL.test(input.name)
      ? "email"
      : DELETES.test(input.name)
        ? "irreversible"
        : // A plain web read keeps its choices: the reading gate still stops an address that
          // carries data after outside content (koala-web-reading-gate.ts).
          input.outsideByName || (input.name !== "web_fetch" && (await koalaOutsideThisTurn(ctx)))
          ? "outside"
          : input.scheduled
            ? "scheduled"
            : undefined;
  if (input.asksEveryTime || reason)
    return { onceOnly: true, ...(reason ? { koalaOnceReason: reason } : {}) };
  const kind = koalaKindRuleFor(input.name, input.connectorKind);
  return { onceOnly: false, ...(kind ? { koalaKindRule: kind } : {}) };
}
