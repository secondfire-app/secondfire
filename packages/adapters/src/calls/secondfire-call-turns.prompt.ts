/** Joins the turn that cut off the bot's last reply: the chat keeps the reply whole. */
export function interruptedReplyNote(heard: string): string {
  const reached = heard
    ? `They heard it only up to: ${JSON.stringify(heard).replaceAll("<", "\\u003c")}.`
    : "They heard none of it.";
  return `<interrupted_reply>\nThe caller cut off your last spoken reply. ${reached} Do not treat the rest as said; bring it up again only if it still matters.\n</interrupted_reply>`;
}
