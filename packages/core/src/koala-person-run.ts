/** Koala distinguishes a person in the app from scheduled or external work. */
export function isKoalaPersonStartedRun(trigger: string, followUpFromUser: boolean): boolean {
  if (trigger === "follow_up") return followUpFromUser;
  return trigger === "user" || trigger === "call_end";
}
