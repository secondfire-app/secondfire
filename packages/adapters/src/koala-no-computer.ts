import type { SandboxProvider } from "@rakazo/adapter-kit";
import { isKoalaNoComputerRunError, KOALA_NO_COMPUTER_TOOL_ERROR } from "@rakazo/core";

/**
 * Koala fork: with no computer in this installation (SANDBOX_PROVIDER=none, or a provider whose
 * key is missing) the agent still answers. Tools that work on the agent's own computer are not
 * offered; the person's own desktop (user_computer_*) is a different computer and stays.
 */
export const KOALA_BOT_COMPUTER_TOOL_NAMES = [
  "computer_observe",
  "computer_act",
  "browser_navigate",
  "browser_snapshot",
  "browser_act",
  "list_files",
  "read_file",
  "write_file",
  "attach_file",
  "render_plot",
  "shell",
  "open_path",
  "launch_app",
  "request_takeover",
] as const;

const BOT_COMPUTER_TOOLS: ReadonlySet<string> = new Set(KOALA_BOT_COMPUTER_TOOL_NAMES);

/** Told to the agent in place of the computer and workspace guidance. */
export const KOALA_NO_COMPUTER_INSTRUCTION =
  "You have no computer in this installation: you cannot run commands, write files, or use a browser. You can still read and search files attached to this chat with read_attachment and search_attachment. When a request needs a computer, say so in one sentence, then do what you can without one, such as writing the content or the steps in your reply.";

/**
 * In place of the computer paths of the chat's attachments: with no computer they are read with
 * read_attachment, by name. An image visible in the input needs no tool.
 */
export function koalaNoComputerFilesInstruction(
  current: ReadonlyArray<{ name: string; mimeType: string; size: number }>,
  earlier: ReadonlyArray<{ name: string; mimeType: string; size: number }>,
): string {
  const line = (file: { name: string; mimeType: string; size: number }) =>
    `- ${JSON.stringify(file.name)} (${file.mimeType}, ${file.size} bytes)`;
  return [
    current.length
      ? [
          "Attachments in this message. If an image is visible directly in your input, answer from it. Read any other attachment with read_attachment, passing its name, before answering about its contents; search a long one with search_attachment:",
          ...current.map(line),
        ].join("\n")
      : "",
    earlier.length
      ? [
          "Files attached earlier in this chat, readable with read_attachment and search_attachment:",
          ...earlier.map(line),
        ].join("\n")
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Whether this agent's computer cannot start at all. Both the provider chosen for this agent and
 * the installation's own provider must be the no-computer one: a stored computer from an earlier
 * setting, or an account with its own provider, still has a computer.
 */
export function koalaBotHasNoComputer(
  sandbox: Pick<SandboxProvider, "describe">,
  computerKind: string | undefined,
): boolean {
  return computerKind === "none" && sandbox.describe().id === "none";
}

/** The built-in tools to turn off for this run, added to the bot's own disabled tools. */
export function koalaNoComputerDisabledTools(noComputer: boolean): readonly string[] {
  return noComputer ? KOALA_BOT_COMPUTER_TOOL_NAMES : [];
}

/**
 * A call to a computer tool the run was not offered, which still answers as a tool. The name is
 * checked first, so other tools never look at the run's computer.
 */
export function koalaNoComputerToolRefused(toolName: string, noComputer: () => boolean): boolean {
  return BOT_COMPUTER_TOOLS.has(toolName) && noComputer();
}

/** A tool that needed the computer gets this error; the run goes on. */
export class KoalaNoComputerError extends Error {
  readonly code = "KOALA_NO_COMPUTER";
  constructor(options?: { cause?: unknown }) {
    super(KOALA_NO_COMPUTER_TOOL_ERROR, options);
    this.name = "KoalaNoComputerError";
  }
}

/** Whether a failed computer start means only that there is no computer. */
export function isKoalaNoComputerError(error: unknown): boolean {
  return (
    error instanceof KoalaNoComputerError ||
    (error instanceof Error && isKoalaNoComputerRunError(error.message))
  );
}

/** The provider's own no-computer error becomes the one the model reads; others pass through. */
export function koalaNoComputerToolError(error: unknown): unknown {
  return !(error instanceof KoalaNoComputerError) && isKoalaNoComputerError(error)
    ? new KoalaNoComputerError({ cause: error })
    : error;
}
