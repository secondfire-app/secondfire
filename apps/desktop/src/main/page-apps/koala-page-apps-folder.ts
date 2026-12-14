/** Finder and Start Menu folder for installed page apps. Tests keep the original name. */
export function pageAppsFolderName(): string {
  return process.env.KOALA_DESKTOP_UPDATES === "1" ? "Koala Team Apps" : "Rakazo Apps";
}
