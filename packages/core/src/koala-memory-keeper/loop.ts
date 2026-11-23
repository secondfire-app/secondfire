import type { KoalaKeeperFixKind } from "./mechanical.js";

/**
 * Koala fork, custode della memoria: every run ends by one of three exits, decided here in code
 * and never by the model. Goal reached when nothing is left; budget spent when the model calls,
 * the rounds or the time run out; two rounds in a row without improvement.
 */
export type KoalaKeeperExit = "goal" | "budget" | "no_progress";
export type KoalaKeeperRound = {
  /** What this round changed or asked: fixes written plus questions filed plus sheets reviewed. */
  progress: number;
  /** Work still waiting: sheets not yet reviewed and mechanical fixes not yet written. */
  remaining: number;
  /** False once the budget is spent: model calls, rounds or time. */
  budgetLeft: boolean;
};

export const KOALA_KEEPER_ROUNDS_MAX = 6;

export async function koalaKeeperLoop(input: {
  maxRounds?: number;
  round: (index: number) => Promise<KoalaKeeperRound>;
}): Promise<{ exit: KoalaKeeperExit; rounds: number }> {
  const maxRounds = input.maxRounds ?? KOALA_KEEPER_ROUNDS_MAX;
  let still = 0;
  for (let index = 1; ; index++) {
    const round = await input.round(index);
    if (round.remaining <= 0) return { exit: "goal", rounds: index };
    still = round.progress > 0 ? 0 : still + 1;
    if (still >= 2) return { exit: "no_progress", rounds: index };
    if (!round.budgetLeft || index >= maxRounds) return { exit: "budget", rounds: index };
  }
}

/** A budget the model sender asks before every call: past the limit nothing is sent. */
export class KoalaKeeperBudget {
  private used = 0;
  constructor(
    readonly maxCalls: number,
    private readonly deadline: number,
    private readonly now: () => number = Date.now,
  ) {}
  get calls() {
    return this.used;
  }
  left() {
    return this.used < this.maxCalls && this.now() < this.deadline;
  }
  take() {
    if (!this.left()) return false;
    this.used++;
    return true;
  }
}

/**
 * A rule the keeper proposes to an agent that made the same mistake more than once. It reaches
 * the agent only after a person confirms it through «Correggi e ricorda».
 */
export const KOALA_KEEPER_RULES: Partial<
  Record<KoalaKeeperFixKind, { situation: string; rule: string }>
> = {
  link_form: {
    situation: "Quando scrivi in un foglio della memoria un collegamento a un altro foglio.",
    rule: "Scrivi i collegamenti fra fogli come [[cartella/foglio]]: percorso dalla radice della memoria, senza .md.",
  },
  link_moved: {
    situation: "Quando colleghi un foglio della memoria che potrebbe essere stato spostato.",
    rule: "Prima di scrivere un collegamento controlla il percorso attuale del foglio e usa quello.",
  },
  title_added: {
    situation: "Quando crei un foglio nuovo nella memoria.",
    rule: "Ogni foglio comincia con un titolo: una riga «# Titolo».",
  },
  duplicate_deleted: {
    situation: "Quando vuoi salvare nella memoria qualcosa che forse c'è già.",
    rule: "Prima di creare un foglio cerca se ne esiste già uno uguale: se c'è, aggiorna quello.",
  },
};

/** How many times an agent must repeat a mistake before the keeper proposes a rule. */
export const KOALA_KEEPER_RULE_AFTER = 2;
