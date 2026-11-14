/** Test setup resets loaded applications without importing native or browser entry points. */
const resets = new Set<() => void>();

/** Registers only in tests; production locale selection and persistence are unchanged. */
export function registerTestLocaleReset(reset: () => void): void {
  if (typeof process !== "undefined" && process.env.NODE_ENV === "test") resets.add(reset);
}

/** Called by the common setup before each file and after its imports have run. */
export function resetApplicationLocalesForTests(): void {
  if (typeof process === "undefined" || process.env.NODE_ENV !== "test")
    throw new Error("Test locale preparation requires NODE_ENV=test");
  for (const reset of resets) reset();
}
