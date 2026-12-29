// Keep the independent lexical view from 45452c4116 alongside the syntax tree.
// The two readers share the same policy and never execute the input.
import type { TokenizedSegment, tokenizeShell } from "./shell-command-lexer.js";

/**
 * Quote-aware shell lexer that extracts command segments separated by `&&`, `||`, `;`, `|`, `&`,
 * `(`, `)`, `{`, `}`, or newlines, while flagging output redirections, ANSI-C quotes, unresolved
 * glob/brace/variable expansions, and command/process substitutions.
 */
export function readPreviousShell(input: string): ReturnType<typeof tokenizeShell> {
  const segments: TokenizedSegment[] = [];
  let currentSegment: string[] = [];
  let segmentHasExpansion = false;
  let currentToken = "";
  // Bash starts a word at a quote even when the quotes are empty, so `''#` is not a comment.
  let wordStarted = false;
  let inSingle = false;
  let inDouble = false;
  let inAnsiSingle = false;
  let hasRedirection = false;
  let hasSubstitution = false;
  let hasBackground = false;
  let hasAnsiQuote = false;

  const flushToken = () => {
    if (currentToken.length > 0) {
      currentSegment.push(currentToken);
      currentToken = "";
    }
    wordStarted = false;
  };
  const flushSegment = () => {
    flushToken();
    if (currentSegment.length > 0) {
      segments.push({ tokens: currentSegment, hasExpansion: segmentHasExpansion });
      currentSegment = [];
      segmentHasExpansion = false;
    }
  };

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    const next = input[i + 1];

    if (inAnsiSingle) {
      if (ch === "\\" && next !== undefined) {
        currentToken += next;
        i++;
        continue;
      }
      if (ch === "'") inAnsiSingle = false;
      else currentToken += ch;
      continue;
    }

    if (inSingle) {
      if (ch === "'") inSingle = false;
      else currentToken += ch;
      continue;
    }

    if (inDouble) {
      if (ch === "\\" && next !== undefined) {
        currentToken += next;
        i++;
        continue;
      }
      if (ch === '"') {
        inDouble = false;
        continue;
      }
      if (ch === "`" || (ch === "$" && next === "(")) {
        hasSubstitution = true;
      } else if (ch === "$" && next !== undefined && /[A-Za-z_0-9{@*#?$!-]/.test(next)) {
        segmentHasExpansion = true;
      }
      currentToken += ch;
      continue;
    }

    if (ch === "\\" && next !== undefined) {
      if (next === "\n") {
        i++;
        continue;
      }
      currentToken += next;
      i++;
      continue;
    }
    if (ch === "$" && next === "'") {
      hasAnsiQuote = true;
      inAnsiSingle = true;
      wordStarted = true;
      i++;
      continue;
    }
    if (ch === "$" && next === '"') {
      hasAnsiQuote = true;
      inDouble = true;
      wordStarted = true;
      i++;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      wordStarted = true;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      wordStarted = true;
      continue;
    }
    if (ch === "#" && currentToken.length === 0 && !wordStarted) {
      while (i < input.length && input[i] !== "\n") i++;
      flushSegment();
      continue;
    }
    if (ch === "`" || (ch === "$" && next === "(")) {
      hasSubstitution = true;
      currentToken += ch;
      continue;
    }
    if ((ch === "<" || ch === ">") && next === "(") {
      hasSubstitution = true;
      currentToken += ch;
      continue;
    }
    if (ch === "(" || ch === ")") {
      flushSegment();
      continue;
    }
    if (ch === "{" || ch === "}") {
      if (
        currentToken.length > 0 ||
        (ch === "{" && next !== undefined && !/\s/.test(next) && next !== ";")
      ) {
        segmentHasExpansion = true;
        currentToken += ch;
        continue;
      }
      flushSegment();
      continue;
    }
    if (ch === ">") {
      hasRedirection = true;
      flushToken();
      if (next === ">" || next === "&" || next === "|") i++;
      continue;
    }
    if (ch === "<") {
      if (next === ">") {
        hasRedirection = true;
        flushToken();
        i++;
        continue;
      }
      if (next === "<") {
        flushToken();
        i++;
        if (input[i + 1] === "<" || input[i + 1] === "-") i++;
        continue;
      }
      flushToken();
      continue;
    }
    if (ch === "&" && next === ">") {
      hasRedirection = true;
      flushToken();
      i++;
      if (input[i + 1] === ">") i++;
      continue;
    }
    if (ch === "\n" || ch === ";") {
      flushSegment();
      continue;
    }
    if (ch === "|") {
      flushSegment();
      if (next === "|" || next === "&") i++;
      continue;
    }
    if (ch === "&") {
      if (next === "&") {
        flushSegment();
        i++;
        continue;
      }
      hasBackground = true;
      flushSegment();
      continue;
    }
    if (/\s/.test(ch)) {
      flushToken();
      continue;
    }
    // Strip fd prefix before `>` (e.g. `2>/dev/null` or `2>&1`), checking exact target boundary.
    if (/^\d+$/.test(currentToken + ch) && next === ">") {
      const fdTarget = input.slice(i + 2).trimStart();
      if (
        !/^\/dev\/null(?:[\s;|&)}]|$)/.test(fdTarget) &&
        !/^&[12](?:[\s;|&)}]|$)/.test(fdTarget)
      ) {
        hasRedirection = true;
      }
      currentToken = "";
      i++;
      if (input[i + 1] === ">" || input[i + 1] === "&") i++;
      continue;
    }
    if (
      ch === "*" ||
      ch === "?" ||
      (ch === "[" && (currentToken.length > 0 || (next !== undefined && !/\s/.test(next))))
    ) {
      segmentHasExpansion = true;
    } else if (ch === "$" && next !== undefined && /[A-Za-z_0-9{@*#?$!-]/.test(next)) {
      segmentHasExpansion = true;
    }
    currentToken += ch;
  }

  flushSegment();
  return {
    segments,
    substitutions: extractSubstitutions(input),
    hasRedirection,
    hasSubstitution,
    hasBackground,
    hasUnclosedQuote: inSingle || inDouble || inAnsiSingle,
    hasAnsiQuote,
  };
}

/**
 * Extract inner command strings from `$(...)` and backticks (outside single quotes, including
 * inside double quotes) so hard blocks and Block/Ask command rules inspect substituted commands.
 */
function extractSubstitutions(input: string): string[] {
  const results: string[] = [];
  let inSingle = false;
  let inDouble = false;
  let atWordStart = true;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    const next = input[i + 1];
    if (inSingle) {
      if (ch === "'") inSingle = false;
      continue;
    }
    if (ch === "\\" && next !== undefined) {
      atWordStart = false;
      i++;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = true;
      atWordStart = false;
      continue;
    }
    if (ch === '"') {
      inDouble = !inDouble;
      atWordStart = false;
      continue;
    }
    if (!inDouble && ch === "#" && atWordStart) {
      while (i < input.length && input[i] !== "\n") i++;
      atWordStart = true;
      continue;
    }
    if (!inDouble && /[\s;|&(\n)]/.test(ch)) {
      atWordStart = true;
      continue;
    }
    if (ch === "$" && next === "(") {
      atWordStart = false;
      let depth = 1;
      let j = i + 2;
      let subSingle = false;
      let subDouble = false;
      while (j < input.length && depth > 0) {
        const c = input[j]!;
        if (subSingle) {
          if (c === "'") subSingle = false;
        } else if (c === "\\" && j + 1 < input.length) {
          j++;
        } else if (c === "'" && !subDouble) {
          subSingle = true;
        } else if (c === '"') {
          subDouble = !subDouble;
        } else if (!subDouble && c === "(") {
          depth++;
        } else if (!subDouble && c === ")") {
          depth--;
          if (depth === 0) break;
        }
        j++;
      }
      const inner = input.slice(i + 2, j).trim();
      if (inner) results.push(inner);
      i = j;
      continue;
    }
    if (ch === "`") {
      atWordStart = false;
      let j = i + 1;
      let inner = "";
      while (j < input.length && input[j] !== "`") {
        if (input[j] === "\\" && j + 1 < input.length) {
          inner += input[j + 1];
          j += 2;
          continue;
        }
        inner += input[j];
        j++;
      }
      if (inner.trim()) results.push(inner.trim());
      i = j;
      continue;
    }
    atWordStart = false;
  }
  return results;
}
