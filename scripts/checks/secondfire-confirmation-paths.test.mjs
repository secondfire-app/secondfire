import assert from "node:assert/strict";
import { test } from "node:test";

import { checkConfirmations } from "../secondfire/checks/confirmation-paths.mjs";

test("approval surfaces, tools and the Pilot runtime select the confirmation suite", () => {
  for (const path of [
    "packages/db/src/threads/thread-ask.ts",
    "packages/adapters/src/approvals/home-send/receipt.ts",
    "packages/core/src/runs/external-effect-status.ts",
    "apps/web/src/components/messages/AskCard.tsx",
    "packages/core/src/asks/classify.ts",
    "apps/api/src/threads/secondfire-home-mail.ts",
    "apps/mobile/components/messages/ask/action-row.tsx",
    "apps/web/src/secondfire-look/decisions/undo.tsx",
    "packages/adapters/src/runs/tools/mailer.ts",
    "packages/adapters/src/mcp/mcp-connector.ts",
    "packages/secondfire/src/runtime.ts",
    "infra/sandboxes/computer/secondfire-freefall/bridge.py",
    "packages/testkit/src/product/secondfire-pilot.postgres.test.ts",
    "vitest.processes.json",
    ".github/workflows/secondfire-checks.yml",
  ]) {
    assert.equal(checkConfirmations([path]), true, path);
  }
});

test("inspect the whole change, including removed paths, without selecting ordinary views", () => {
  const views = Array(310).fill("apps/web/src/pages/space/Calendar.tsx");
  assert.equal(checkConfirmations([...views, "docs/secondfire/MAP.md"]), false);
  assert.equal(checkConfirmations([...views, "old/ApproveAction.ts", "new/Action.ts"]), true);
});
