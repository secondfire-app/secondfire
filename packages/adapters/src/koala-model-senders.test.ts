import { readdirSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const root = fileURLToPath(new URL("../../../", import.meta.url));
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory())
      return entry.name === "generated" ? [] : sources(resolve(dir, entry.name));
    if (!/\.[cm]?[jt]sx?$/.test(entry.name) || /\.(?:test|spec)[.-]/.test(entry.name)) return [];
    return [resolve(dir, entry.name)];
  });
}
it("keeps model SDK and direct inference send sites inside their reviewed boundaries", () => {
  // Three low-level Pi shims implement a registered provider. Each is invoked by the gated SDK dispatcher.
  const reviewed = new Map([
    ["packages/adapters/src/koala-model-gateway.ts", 1],
    ["packages/adapters/src/approvals/http-decisions.ts", 2],
    ...[
      "openai",
      "openai-compatible",
      "openrouter",
      "macos",
      "elevenlabs",
      "cartesia",
      "fish-audio",
      "xai",
      "scripted",
    ].map(
      (provider) =>
        [`packages/adapters/src/providers/voice/${provider}/${provider}-voice.ts`, 1] as const,
    ),
    ["packages/adapters/src/runtime/pi/models/pi-local-provider.ts", 1],
    ["packages/adapters/src/runtime/pi/models/pi-openai-compatible-provider.ts", 1],
    ["packages/adapters/src/runtime/pi/tools/pi-tool-call-guard.ts", 1],
  ]);
  const found = new Map<string, number>();
  for (const file of [
    "apps/api/src",
    "apps/worker/src",
    "packages/adapters/src",
    "packages/core/src",
    "packages/memory/src",
  ].flatMap((dir) => sources(resolve(root, dir)))) {
    const code = readFileSync(file, "utf8");
    const matches = code.match(
      /\.\s*(?:streamSimple|completeSimple)\s*\(|\.(?:chat\.completions|messages|responses)\.create\s*\(|\bnew\s+(?:Anthropic|OpenAI|GoogleGenAI|\w+VoiceProvider)\s*\(|\b(?:generateText|embedMany|generateContent)\s*\(|https:\/\/(?:api\.typesafe\.ai\/v1\/systemone|openrouter\.ai\/api\/alpha\/decisions)|\bfetch\s*\(\s*[`"'][^\n]*\/(?:embeddings|chat\/completions|v1\/messages|v1\/responses)\b/g,
    );
    if (matches) found.set(relative(root, file), matches.length);
  }
  expect(found).toEqual(reviewed);
});

it("gives every product Pi runtime the Gateway", () => {
  // A runtime built without it refuses every turn; a new upstream one must be wired, not left out.
  const missing: string[] = [];
  let built = 0;
  for (const file of ["apps/api/src", "apps/worker/src", "packages/adapters/src"].flatMap((dir) =>
    sources(resolve(root, dir)),
  )) {
    const code = readFileSync(file, "utf8");
    for (const match of code.matchAll(/\bnew\s+PiAgentRuntime\s*\(([^)]*)\)/g)) {
      built += 1;
      if (!/\bgateway\s*:/.test(match[1] ?? "")) missing.push(relative(root, file));
    }
  }
  expect(built).toBeGreaterThanOrEqual(3);
  expect(missing).toEqual([]);
});
