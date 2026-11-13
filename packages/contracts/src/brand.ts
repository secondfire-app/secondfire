// Koala fork: display names live here; package names and wire identifiers stay unchanged.
export const BRAND_NAME = "Koala";
export const BRAND_FULL_NAME = "Koala Manager";

/** Rebrand catalog values before interpolation, leaving message ids and user input intact. */
export function withBrandName<T>(messages: T, name: string = BRAND_NAME): T {
  if (typeof messages === "string") return messages.replace(/Rakazo/g, name) as T;
  if (Array.isArray(messages)) return messages.map((value) => withBrandName(value, name)) as T;
  if (messages !== null && typeof messages === "object") {
    return Object.fromEntries(
      Object.entries(messages).map(([key, value]) => [key, withBrandName(value, name)]),
    ) as T;
  }
  return messages;
}
