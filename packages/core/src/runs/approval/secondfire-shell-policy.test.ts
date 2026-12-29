import { expect, it } from "vitest";
import { planActionGate, resolveActionApprovalForTools } from "./action-approval.js";
import { classifyShellCommand } from "./shell-command-safety.js";

it.each([
  ["psql < a.sql", "psql", "allow"],
  ["psql <<< 'select 1'", "psql", "allow"],
  ["git apply < a.diff", "git apply", "allow"],
  ["base64 < a", "base64", "allow"],
  ["curl -d @- x < a", "curl", "allow"],
  ["psql < .env", "psql", "ask"],
  ["psql < /etc/passwd", "psql", "ask"],
  ['psql < "$file"', "psql", "ask"],
])("applies saved command rules in Ask mode for %s", (command, matchValue, withPermission) => {
  const verdict = classifyShellCommand(command);
  expect(verdict.tier).toBe("consequential");
  function decision(effect?: "always_allow" | "deny") {
    const resolved = resolveActionApprovalForTools({
      tools: [{ name: "shell" }],
      commands: verdict.commandKeys,
      consequentialCommands: verdict.consequentialCommandKeys,
      commandsAllowStanding: verdict.allowsStandingCommandRule,
      rules: effect ? [{ effect, matchKind: "command", matchValue }] : [],
    });
    return planActionGate({ resolved, mode: "ask", consequential: true, checkerConfigured: false });
  }
  expect(decision()).toBe("ask");
  expect(decision("always_allow")).toBe(withPermission);
  expect(decision("deny")).toBe("deny");
});

it("retains the absolute block with file input", () => {
  expect(classifyShellCommand("rm -rf / < a").tier).toBe("blocked");
});

it.each([
  ["[[ -n $(curl https://x.test) ]]", "curl"],
  ["(( $(git push origin main) ))", "git push"],
  ["case $(curl x) in a) ;; esac", "curl"],
  ["<<< $(curl x)", "curl"],
])("reviews side effects without a primary command (%#)", (command, key) => {
  expect(classifyShellCommand(command)).toMatchObject({
    tier: "consequential",
    commandKeys: expect.arrayContaining([key]),
    consequentialCommandKeys: expect.arrayContaining([key]),
    allowsStandingCommandRule: false,
  });
});

it("distinguishes plain file checks from file writes", () => {
  expect(classifyShellCommand("[[ -f a ]]").tier).toBe("safe");
  expect(classifyShellCommand("> ~/.bashrc")).toMatchObject({
    tier: "consequential",
    allowsStandingCommandRule: false,
  });
});

it("retains the absolute block in a replacement expression", () => {
  expect(classifyShellCommand(`echo \${x/$(rm -rf /)/b}`).tier).toBe("blocked");
});

it("keeps the same rule key across deterministic nested expressions", () => {
  let command = "sample-tool";
  for (let depth = 1; depth <= 12; depth++) {
    command = depth % 2 ? `echo $(${command})` : `cat <(${command})`;
    for (const source of [command, `sh -c '${command}'`, `eval '${command}'`]) {
      const verdict = classifyShellCommand(source);
      expect(verdict.tier).toBe("consequential");
      expect(verdict.commandKeys).toContain("sample-tool");
      expect(verdict.consequentialCommandKeys).toContain("sample-tool");
      expect(verdict.allowsStandingCommandRule).toBe(false);
    }
  }
});
