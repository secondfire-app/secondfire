/** Mac permission error. Tests keep the original name when the Koala build flag is off. */
export function screenPermissionMessage(): string {
  return (process.env.SECONDFIRE_PILOT || process.env.KOALA_PILOT) === "1"
    ? "Secondfire needs Accessibility and Screen Recording access on this Mac. Ask the user to allow Secondfire in System Settings > Privacy & Security, quit and reopen Secondfire, then try again."
    : "Rakazo needs Accessibility and Screen Recording access on this Mac. Ask the user to allow Rakazo in System Settings > Privacy & Security, quit and reopen Rakazo, then try again.";
}
