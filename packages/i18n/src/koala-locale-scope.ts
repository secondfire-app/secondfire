/** An account-scoped preference, with keys valid in both localStorage and SecureStore. */
export function createLocaleScope() {
  let key: string | null = null;
  let generation = 0;
  const listeners = new Set<() => void>();
  return {
    key: () => key,
    generation: () => generation,
    setUser(userId: string | null, server = ""): boolean {
      // Fixed-width UTF-16 encoding is reversible and cannot collide on separators or punctuation.
      const identity = userId ? JSON.stringify([server, userId]) : null;
      const next =
        identity === null
          ? null
          : `rakazo.uiLocale.user.${Array.from({ length: identity.length }, (_, index) =>
              identity.charCodeAt(index).toString(16).padStart(4, "0"),
            ).join("")}`;
      if (next === key) return false;
      key = next;
      generation += 1;
      for (const listener of listeners) listener();
      return true;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
