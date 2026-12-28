import type { MessageBlock } from "@secondfire/contracts";
import { pilotUnsent } from "@secondfire/i18n/secondfire-pilot-history";

type Unsent = Extract<MessageBlock, { kind: "ask" }>["unsent"];

/** Under a card whose request did not leave: why, and what the person can do. */
export function PilotUnsent({ unsent }: { unsent: Unsent }) {
  return unsent ? (
    <p data-testid="pilot-unsent" className="mt-1 max-w-lg text-body-sm text-muted-foreground">
      {pilotUnsent(unsent)}
    </p>
  ) : null;
}
