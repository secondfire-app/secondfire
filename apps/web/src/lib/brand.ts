// Koala fork: the product name shown to people. The upstream source strings keep their
// original name so upstream changes still apply cleanly; the name is swapped when a
// catalog is loaded.
export const BRAND_NAME = "Koala";
const UPSTREAM_NAME = /Rakazo/g;

/** Returns a copy of a compiled Lingui catalog with the upstream product name replaced. */
export function withBrandName<T>(messages: T): T {
  return replaceIn(messages) as T;
}

function replaceIn(value: unknown): unknown {
  if (typeof value === "string") return value.replace(UPSTREAM_NAME, BRAND_NAME);
  if (Array.isArray(value)) return value.map(replaceIn);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
        key,
        replaceIn(entry),
      ]),
    );
  }
  return value;
}
