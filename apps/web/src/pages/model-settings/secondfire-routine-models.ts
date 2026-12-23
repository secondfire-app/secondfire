/** A routine can name a company local model even when that model has no personal connection. */
export function grantedLocalCatalogModels<
  T extends { provider: string; id: string; placeholder?: boolean },
>(connected: readonly { provider: string; id: string }[], catalog: readonly T[]): T[] {
  const seen = new Set(connected.map((entry) => `${entry.provider}\0${entry.id}`));
  return catalog.filter(
    (entry) =>
      entry.provider === "local" && entry.placeholder !== true && !seen.has(`local\0${entry.id}`),
  );
}
