/** Joins the turn that cut off the bot's last reply: the chat keeps the reply whole. */
export function interruptedReplyNote(heard: string | undefined): string | undefined {
  if (heard === undefined) return undefined;
  const reached = heard
    ? `They heard it only up to: ${JSON.stringify(heard)}.`
    : "They heard none of it.";
  return `<interrupted_reply>\nThe caller cut off your last spoken reply. ${reached} Do not treat the rest as said; bring it up again only if it still matters.\n</interrupted_reply>`;
}
