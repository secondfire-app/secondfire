import { readFileSync } from "node:fs";

const gatePaths = [
  /approv|confirm|external[-_]?effect|home-(?:mail|send)|pilot|freefall|tool/i,
  /(?:^|\/)(?:mcp|decisions)(?:\/|$)|(?:\/|-)ask(?:s?[/.-]|card)/i,
  /^packages\/secondfire\/src\//,
  /^apps\/web\/src\/secondfire-look\/home\/(?:request|mail-)/,
  /^(?:vitest\.(?:processes\.json|config\.ts)|\.github\/workflows\/secondfire-checks\.yml)$/,
];

export function checkConfirmations(paths) {
  return paths.some((path) => gatePaths.some((pattern) => pattern.test(path)));
}

if (import.meta.main) {
  const paths = readFileSync(0, "utf8").split("\0");
  console.log(`run=${checkConfirmations(paths)}`);
}
