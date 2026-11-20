import { BUILTIN_TOOL_NAMES } from "@rakazo/contracts";
import { isKoalaNoComputerRunError, KOALA_NO_COMPUTER_TOOL_ERROR } from "@rakazo/core";
import { describe, expect, it } from "vitest";
import { createSandboxProvider } from "./computers/sandbox/sandbox-factory.js";
import {
  isKoalaNoComputerError,
  KOALA_BOT_COMPUTER_TOOL_NAMES,
  KoalaNoComputerError,
  koalaBotHasNoComputer,
  koalaNoComputerDisabledTools,
  koalaNoComputerToolError,
  koalaNoComputerToolRefused,
} from "./koala-no-computer.js";
import { NO_SANDBOX_MESSAGE } from "./providers/computer/none/none-sandbox.js";
import { USER_COMPUTER_SHELL_TOOL } from "./runs/tools/run-tools-user-computer.js";

const sandbox = (id: string) => ({ describe: () => ({ id }) }) as never;

describe("Koala without a computer", () => {
  it("recognizes both messages of the no-computer provider", async () => {
    expect(isKoalaNoComputerRunError(NO_SANDBOX_MESSAGE)).toBe(true);
    const missingKey = await createSandboxProvider("e2b", {});
    expect(missingKey.describe().id).toBe("none");
    const failure = await missingKey
      .provision({ botId: "bot-1", homePath: "/home" }, {} as never)
      .catch((error: unknown) => error);
    expect(isKoalaNoComputerError(failure)).toBe(true);
    expect((failure as Error).message).toContain("SANDBOX_PROVIDER=e2b");
  });

  it("finds no computer only when both the agent's and the installation's provider are none", () => {
    expect(koalaBotHasNoComputer(sandbox("none"), "none")).toBe(true);
    // A computer stored under an earlier setting, or an account's own provider, still runs.
    expect(koalaBotHasNoComputer(sandbox("docker"), "none")).toBe(false);
    expect(koalaBotHasNoComputer(sandbox("none"), "e2b")).toBe(false);
    expect(koalaBotHasNoComputer(sandbox("none"), undefined)).toBe(false);
  });

  it("turns off only real built-in tools of the agent's own computer", () => {
    for (const name of KOALA_BOT_COMPUTER_TOOL_NAMES)
      expect(BUILTIN_TOOL_NAMES as readonly string[]).toContain(name);
    expect(KOALA_BOT_COMPUTER_TOOL_NAMES).not.toContain(USER_COMPUTER_SHELL_TOOL);
    expect(koalaNoComputerDisabledTools(true)).toEqual(KOALA_BOT_COMPUTER_TOOL_NAMES);
    expect(koalaNoComputerDisabledTools(false)).toEqual([]);
    expect(koalaNoComputerToolRefused("shell", () => true)).toBe(true);
    expect(koalaNoComputerToolRefused("shell", () => false)).toBe(false);
    const notAsked = () => {
      throw new Error("a tool without the computer must not look at it");
    };
    expect(koalaNoComputerToolRefused("web_search", notAsked)).toBe(false);
  });

  it("gives the model a plain error and passes other failures through", () => {
    const converted = koalaNoComputerToolError(new Error(NO_SANDBOX_MESSAGE));
    expect(converted).toBeInstanceOf(KoalaNoComputerError);
    expect((converted as Error).message).toBe(KOALA_NO_COMPUTER_TOOL_ERROR);
    const outage = new Error("provider unavailable");
    expect(koalaNoComputerToolError(outage)).toBe(outage);
    expect(isKoalaNoComputerError(outage)).toBe(false);
  });
});
