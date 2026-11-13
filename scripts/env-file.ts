// Aggiorna solo le chiavi gestite dallo script e conserva righe, commenti e variabili
// aggiunte a mano (per esempio EMBEDDING_BASE_URL).
const ASSIGNMENT = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/;
export function mergeEnvFile(existing: string, owned: Readonly<Record<string, string>>): string {
  const written = new Set<string>();
  const lines = existing === '' ? [] : existing.replace(/\r?\n$/, '').split(/\r?\n/);
  const kept = lines.flatMap(line => {
    const key = ASSIGNMENT.exec(line)?.[1];
    if (key === undefined || !(key in owned)) return [line];
    if (written.has(key)) return [];
    written.add(key);
    return [`${key}=${owned[key]}`];
  });
  const added = Object.entries(owned).filter(([key]) => !written.has(key)).map(([key, value]) => `${key}=${value}`);
  return [...kept, ...added].join('\n') + '\n';
}
