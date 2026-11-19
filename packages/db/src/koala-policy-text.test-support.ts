/**
 * Koala fork: policy text as the catalog prints it, with the operands of every AND chain in a
 * fixed order. Migration 29990117210000_koala_chats_review_barrier builds the chat barriers by
 * reading pg_attribute without ORDER BY, so the same predicates can come out as «threadId …
 * AND sourceMessageId …» or the other way round, depending on the plan PostgreSQL picks for
 * that catalog query (column number order or the name index). The policies mean the same; the
 * upgrade tests compare them after this, and still compare everything else exactly.
 */
function topLevelParts(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let start = 0;
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (char === "'") quoted = !quoted;
    if (quoted) continue;
    if (char === "(") depth++;
    else if (char === ")") depth--;
    else if (depth === 0 && text.startsWith(separator, index)) {
      parts.push(text.slice(start, index));
      start = index + separator.length;
      index += separator.length - 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

function canonical(text: string): string {
  // Each parenthesized group is canonicalized from the inside out.
  let out = "";
  let index = 0;
  while (index < text.length) {
    const char = text[index]!;
    if (char === "'") {
      const end = text.indexOf("'", index + 1);
      out += text.slice(index, end < 0 ? text.length : end + 1);
      index = end < 0 ? text.length : end + 1;
      continue;
    }
    if (char !== "(") {
      out += char;
      index++;
      continue;
    }
    let depth = 0;
    let end = index;
    let quoted = false;
    for (; end < text.length; end++) {
      if (text[end] === "'") quoted = !quoted;
      if (quoted) continue;
      if (text[end] === "(") depth++;
      else if (text[end] === ")" && --depth === 0) break;
    }
    out += `(${canonical(text.slice(index + 1, end))})`;
    index = end + 1;
  }
  // An AND chain with no OR beside it: its operands commute.
  if (topLevelParts(out, " OR ").length > 1) return out;
  const operands = topLevelParts(out, " AND ");
  return operands.length > 1 ? [...operands].sort().join(" AND ") : out;
}

export function koalaCanonicalPolicy(text: string | null): string | null {
  return text === null ? null : canonical(text);
}

/** Catalog rows of pg_policies with their predicates in canonical form. */
export function koalaCanonicalPolicies<
  T extends { qual: string | null; with_check: string | null },
>(rows: T[]): T[] {
  return rows.map((row) => ({
    ...row,
    qual: koalaCanonicalPolicy(row.qual),
    with_check: koalaCanonicalPolicy(row.with_check),
  }));
}
