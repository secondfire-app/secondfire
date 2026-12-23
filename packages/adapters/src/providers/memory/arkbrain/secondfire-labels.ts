// compat-shim(after v0.40.0): a label filter is an AND, so query each generation independently.
const previous = "koala-";
const current = "secondfire-";
const managed = /^(?:note$|note-scope:|note-bot:|team-learning$|entry$|rule$|sheet$)/;

function rename(label: string, from: string, to: string) {
  const suffix = label.slice(from.length);
  return label.startsWith(from) && managed.test(suffix) ? to + suffix : label;
}

export function currentLabels(labels: string[]) {
  return [...new Set(labels.map((label) => rename(label, previous, current)))];
}

export async function readBoth<T extends { id: string }>(
  labels: string[],
  read: (labels: string[]) => Promise<T[]>,
  rank?: { score: (row: T) => number; limit: number },
) {
  const names = currentLabels(labels);
  const old = names.map((name) => rename(name, current, previous));
  const rows = await read(names);
  if (old.some((name, i) => name !== names[i])) rows.push(...(await read(old)));
  if (rank) rows.sort((a, b) => rank.score(b) - rank.score(a));
  const seen = new Set<string>();
  return rows
    .filter(({ id }) => {
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .slice(0, rank?.limit);
}
