import type { ParsedScript } from "unbash";
import { parse } from "unbash";

// TestCommand itself sets hasSubstitution. Exempt only a complete, literal file predicate.
export function literalFileTest(input: string): string | undefined {
  return /^\[\[[ \t]+-[def][ \t]+([a-zA-Z0-9_./-]+)[ \t]+\]\]$/.exec(input)?.[1];
}

// A parameter replacement can split a substitution at a path separator. Read the
// expansion in isolation so the shell parser, not the replacement delimiter, finds its end.
export function substitutionSource(script: ParsedScript, source: string): string {
  if (script.source !== undefined) return script.source;
  const start = script.pos - 2;
  if (start >= 0 && source[script.end] === "/" && source.startsWith("$(", start)) {
    const command = parse(source.slice(start)).commands[0]?.command;
    const part = command?.type === "Command" ? command.name?.parts?.[0] : undefined;
    if (part?.type === "CommandExpansion" && part.text.endsWith(")")) {
      return part.text.slice(2, -1);
    }
  }
  return source.slice(script.pos, script.end);
}
