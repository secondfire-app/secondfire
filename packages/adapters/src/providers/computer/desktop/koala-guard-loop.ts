import { literalCommandToken } from "./desktop-guard-words.js";

/**
 * Koala fork, revisione della chat del Coordinatore (21/11/2026): two ordinary commands were
 * refused, a loop over the chat's logos («unresolved variable $f») and a headless screenshot with
 * a new profile of its own («browser profile path»). The guard protects the desktop's lifecycle
 * and its own browser profile; these never touch them.
 */

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/u;
// A glob the shell expands to names in the folder: no expansion, quote or command inside.
const PLAIN_GLOB = /^[\w./*?[\]+,:@%~^=-]+$/u;

/**
 * `for NAME in WORDS`: the words the loop gives NAME, joined, when each is a literal or a plain
 * glob. The guard checks the loop's words themselves like any other word, so a body that uses
 * NAME is checked as if it named them.
 */
export function koalaForLoopBinding(
  words: readonly string[],
): { name: string; value: string } | undefined {
  if (literalCommandToken(words[0] ?? "") !== "for") return undefined;
  const name = literalCommandToken(words[1] ?? "");
  if (!name || !NAME.test(name) || literalCommandToken(words[2] ?? "") !== "in") return undefined;
  const values: string[] = [];
  for (const raw of words.slice(3)) {
    const literal = literalCommandToken(raw);
    if (literal !== undefined) values.push(literal);
    else if (PLAIN_GLOB.test(raw)) values.push(raw);
    else return undefined;
  }
  return values.length ? { name, value: values.join(" ") } : undefined;
}

/**
 * A browser profile folder the desktop's browser never uses: a new folder under /tmp, outside
 * Koala's own /tmp/rakazo. The desktop's profiles live in ~/.browser-profiles.
 */
export function koalaFreshProfileDir(value: string | undefined): boolean {
  if (!value?.startsWith("/tmp/")) return false;
  const segments = value.split("/");
  if (segments.includes("..") || segments.includes(".")) return false;
  const first = segments[2] ?? "";
  if (!first || first === "rakazo" || first.startsWith(".")) return false;
  return !value.toLowerCase().includes(".browser-profiles");
}

/** The value of a --user-data-dir flag at this word: after «=», or the next word. */
export function koalaUserDataDirAt(words: readonly string[], index: number): string | undefined {
  const word = words[index] ?? "";
  if (word.startsWith("--user-data-dir=")) return word.slice("--user-data-dir=".length);
  if (word === "--user-data-dir") return words[index + 1];
  return undefined;
}
