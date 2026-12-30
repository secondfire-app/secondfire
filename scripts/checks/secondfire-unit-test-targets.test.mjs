import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { CHAT_SCREEN_TESTS, unitTestTargets } from "../secondfire/checks/unit-test-targets.mjs";

test("a change to the shared chat pages alone runs what the apps do with them", () => {
  const { targets, required } = unitTestTargets(["packages/core/src/messages/message-pages.ts"]);
  assert.deepEqual(targets, ["packages/core/", ...CHAT_SCREEN_TESTS]);
  assert.ok(required.includes("apps/mobile/lib/thread/thread-search-jump.test.tsx"));
  assert.ok(required.includes("apps/web/src/pages/shell/chat/use-message-jump.test.tsx"));
  for (const file of required) assert.ok(existsSync(file), `${file} is gone: name its new place`);
});

test("other changes run the packages they touch", () => {
  const changed = ["apps/web/src/a.ts", "apps/web/b.ts", "infra/sandboxes/supervisor/src/c.ts"];
  assert.deepEqual(unitTestTargets([...changed, "docs/d.md", ""]), {
    targets: ["apps/web/", "infra/sandboxes/supervisor/"],
    required: [],
  });
  const both = unitTestTargets(["apps/mobile/a.ts", "packages/core/src/threads/b.ts"]);
  assert.ok(!both.targets.includes("apps/mobile/lib/thread/thread-paging.test.tsx"));
  assert.ok(both.required.includes("apps/mobile/lib/thread/thread-paging.test.tsx"));
});

test("the unit test job uses this selection and fails when Vitest leaves a file out", () => {
  const workflow = readFileSync(".github/workflows/secondfire-checks.yml", "utf8");
  assert.match(
    workflow,
    /git diff --name-only HEAD\^1 HEAD \| node scripts\/secondfire\/checks\/unit-test-targets\.mjs/,
  );
  assert.match(workflow, /for file in \$REQUIRED; do/);
});

// A renamed or added project would otherwise leave the job without a word, with all its files.
test("the unit test job runs every Vitest project except the files that start processes", () => {
  const config = readFileSync("vitest.config.ts", "utf8");
  const projects = [...config.slice(config.indexOf("projects: [")).matchAll(/\bname: "([^"]+)"/g)];
  const workflow = readFileSync(".github/workflows/secondfire-checks.yml", "utf8");
  const job = /\n {2}unit-tests:\n[\s\S]*?(?=\n {2}[\w-]+:\n)/.exec(workflow)?.[0] ?? "";
  const chosen = [...job.matchAll(/--project ([\w-]+)/g)].map(([, name]) => name);
  assert.deepEqual(
    [...new Set(chosen)].sort(),
    projects
      .map(([, name]) => name)
      .filter((name) => name !== "processes")
      .sort(),
  );
});
