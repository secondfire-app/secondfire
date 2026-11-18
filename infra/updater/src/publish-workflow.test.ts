import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The publish workflows (publish-server-image.yml, ci.yml) were removed from this fork on
// purpose; only the composite publish action they called is still in the repository.
const publisherText = readFileSync(
  path.resolve(import.meta.dirname, "../../../.github/actions/publish-image/action.yml"),
  "utf8",
);

describe("image publish action", () => {
  it("pins every action it uses to a commit", () => {
    const uses = [...publisherText.matchAll(/uses:\s+([^\s#]+)/g)].map((match) => match[1]);
    expect(uses.length).toBeGreaterThan(0);
    for (const action of uses) {
      expect(action, action).toMatch(/@[0-9a-f]{40}$/);
    }
  });
});

it("keeps all publish workflows and Depot disabled", () => {
  for (const dir of [".github/workflows", ".depot/workflows"]) {
    for (const name of ["publish-server-image.yml", "ci.yml", "test-suites.yml"]) {
      expect(existsSync(path.resolve(import.meta.dirname, "../../..", dir, name))).toBe(false);
    }
  }
});
