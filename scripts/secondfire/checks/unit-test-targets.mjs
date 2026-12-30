/**
 * What the unit test job of a pull request runs: the packages its files touch. The phone, the
 * web app and the desktop mini chat show a chat with functions of `packages/core`, so a change to
 * those also runs the tests of what they do with them.
 *
 * Reads the changed files from standard input and prints `targets` and `required` for GitHub;
 * the job fails if Vitest does not list a required file.
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const SHARED_CHAT = /^packages\/core\/src\/(messages|threads)\//;
export const CHAT_SCREEN_TESTS = [
  "apps/desktop/src/main/mini-chat/thread.test.ts",
  "apps/mobile/lib/thread/secondfire-late-line.test.tsx",
  "apps/mobile/lib/thread/thread-latest.test.tsx",
  "apps/mobile/lib/thread/thread-paging.test.tsx",
  "apps/mobile/lib/thread/thread-search-jump.test.tsx",
  "apps/web/src/pages/shell/chat/secondfire-late-line.test.tsx",
  "apps/web/src/pages/shell/chat/use-message-jump.test.tsx",
  "apps/web/src/pages/shell/chat/use-thread-sync.test.tsx",
];

export function unitTestTargets(changed) {
  const packages = changed.flatMap(
    (file) => /^((apps|packages)\/[^/]+|infra\/sandboxes\/supervisor)\/./.exec(file)?.[1] ?? [],
  );
  const required = changed.some((file) => SHARED_CHAT.test(file)) ? CHAT_SCREEN_TESTS : [];
  const targets = [...new Set(packages)].sort().map((folder) => `${folder}/`);
  const apart = required.filter((file) => !targets.some((folder) => file.startsWith(folder)));
  return { targets: [...targets, ...apart], required };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { targets, required } = unitTestTargets(readFileSync(0, "utf8").split("\n"));
  console.log(`run=${targets.length > 0}`);
  console.log(`targets=${targets.join(" ")}`);
  console.log(`required=${required.join(" ")}`);
}
