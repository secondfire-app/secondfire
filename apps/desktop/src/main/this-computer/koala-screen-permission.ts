/** Mac permission error. Tests keep the original name when the Koala build flag is off. */
export function screenPermissionMessage(): string {
  return process.env.KOALA_PILOT === "1"
    ? "Koala Team needs Accessibility and Screen Recording access on this Mac. Ask the user to allow Koala Team in System Settings > Privacy & Security, quit and reopen Koala Team, then try again."
    : "Rakazo needs Accessibility and Screen Recording access on this Mac. Ask the user to allow Rakazo in System Settings > Privacy & Security, quit and reopen Rakazo, then try again.";
}
