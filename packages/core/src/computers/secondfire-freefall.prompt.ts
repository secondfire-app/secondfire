/** Returned to the bot when the user clicks Stop on a Freefall computer proposal. */
export const SECONDFIRE_FREEFALL_STOPPED_ERROR =
  "The user stopped this action (l'utente ha fermato questa azione). Do not retry it on your own; tell the user and ask how they want to proceed.";

/** Returned to the bot when nobody answers a Freefall computer proposal within 10 minutes. */
export const SECONDFIRE_FREEFALL_EXPIRED_ERROR =
  "Nobody answered within 10 minutes, so this action was stopped (nessuna risposta entro 10 minuti, azione annullata). Do not retry it on your own; tell the user in chat.";

/**
 * Returned to the bot when a Freefall action's full payload cannot be shown completely in a
 * proposal card, so the action is stopped instead of asking the user to confirm hidden content.
 */
export const SECONDFIRE_FREEFALL_UNSHOWABLE_ERROR =
  "This action is too large to show in full in Freefall, so it was stopped without proposing it (azione troppo grande per essere mostrata per intero, fermata). Break it into smaller actions or ask the user how they want to proceed.";
