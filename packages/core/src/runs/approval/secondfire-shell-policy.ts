import { readPreviousShell } from "./secondfire-shell-compat.js";
import { binaryName, tokenizeShell, unwrapCommandWrappers } from "./shell-command-lexer.js";
import type { classifyShellCommand } from "./shell-command-safety.js";

type Verdict = ReturnType<typeof classifyShellCommand>;
export type ShellReview = {
  visit: (source: string) => void;
  unwrap: (tokens: string[]) => string[];
  checkDepth: (depth: number) => boolean;
};
type Inspect = (
  source: string,
  parsed: ReturnType<typeof tokenizeShell>,
  review: ShellReview,
) => Verdict;

// TestCommand itself sets hasSubstitution. Exempt only a complete, literal file predicate.
export function literalFileTest(input: string): string | undefined {
  return /^\[\[[ \t]+-[def][ \t]+([a-zA-Z0-9_./-]+)[ \t]+\]\]$/.exec(input)?.[1];
}

const limit: Verdict = {
  tier: "blocked",
  blockReason: "Cannot fully inspect this command within the review limits.",
  commandKeys: [],
  consequentialCommandKeys: [],
  allowsStandingCommandRule: false,
};

/** Both views vote on every script. A nested name always counts for personal rules,
 * even when the command would be read-only on its own. Only the complete outer
 * command can qualify for standing approval. */
export function reviewShell(input: string, inspect: Inspect, shells: ReadonlySet<string>): Verdict {
  const keys = new Set<string>();
  const consequential = new Set<string>();
  const pending = new Map([[input, 0]]);
  let remaining = 1_048_576;
  let incomplete = false;
  let safe = true;
  let standing = true;
  try {
    for (const [source, depth] of pending) {
      remaining -= source.length;
      if (remaining < 0) return limit;
      const checkDepth = (extra: number) => {
        if (depth + extra <= 32) return true;
        incomplete = true;
        return false;
      };
      const visit = (inner: string) => {
        if (pending.has(inner) || !checkDepth(1)) return;
        // The root is not a fragment. Finish both views so known blocks still win.
        if (pending.size > 512) {
          incomplete = true;
          return;
        }
        pending.set(inner, depth + 1);
      };
      for (const read of [tokenizeShell, readPreviousShell]) {
        const parsed = read(source);
        const result = inspect(source, parsed, {
          visit,
          checkDepth,
          unwrap(tokens) {
            const cmd = unwrapCommandWrappers(tokens, read, checkDepth);
            if (!cmd.length) return cmd;
            const bin = binaryName(cmd[0]!);
            if (bin === "eval") visit(cmd.slice(1).join(" "));
            else if (shells.has(bin)) {
              const flag = cmd.findIndex((arg) => /^-[a-zA-Z]*c[a-zA-Z]*$/.test(arg));
              if (flag >= 0 && cmd[flag + 1]) visit(cmd[flag + 1]!);
            }
            return cmd;
          },
        });
        if (result.tier === "blocked") return result;
        // Only the outer syntax tree knows which quotes are document text.
        if (read === tokenizeShell && depth === 0 && parsed.hasUnclosedQuote) incomplete = true;
        safe &&= result.tier === "safe";
        standing &&= result.allowsStandingCommandRule;
        for (const key of result.commandKeys) keys.add(key);
        for (const key of depth ? result.commandKeys : result.consequentialCommandKeys)
          consequential.add(key);
        // Only the syntax tree can recognize a complete literal predicate.
        if (read === tokenizeShell && result.tier === "safe" && literalFileTest(source)) break;
      }
    }
  } catch {
    // Includes parser stack limits. No partial approval may survive a failed read.
    return limit;
  }
  return {
    tier: safe && !incomplete && pending.size === 1 ? "safe" : "consequential",
    commandKeys: [...keys],
    consequentialCommandKeys: [...consequential],
    allowsStandingCommandRule: standing && !incomplete && pending.size === 1,
    ...(incomplete ? { incomplete: true } : {}),
  };
}
