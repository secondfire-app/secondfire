import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function scope(file) {
  return JSON.parse(readFileSync(file, "utf8")).name.split("/")[0];
}

// The gallery is copied from the PR, but each Vite server must load the
// components and contracts installed in its own checkout.
export function replayAliases(webRoot) {
  const fixtures = scope(new URL("../../apps/web/package.json", import.meta.url));
  const target = scope(resolve(webRoot, "package.json"));
  return fixtures === target ? {} : { [fixtures]: target };
}
