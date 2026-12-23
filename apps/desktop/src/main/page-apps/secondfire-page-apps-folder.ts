/** Finder and Start Menu folder for installed page apps. Tests keep the original name. */
export function pageAppsFolderName(): string {
  return (process.env.SECONDFIRE_PILOT || process.env.KOALA_PILOT) === "1"
    ? "Secondfire Apps"
    : "Rakazo Apps";
}
