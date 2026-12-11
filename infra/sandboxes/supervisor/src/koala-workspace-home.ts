import { managedHomePrefix, resolveManagedHomePath } from "@rakazo/core/node/desktop-runtime";
import type Docker from "dockerode";
import { runContainerCommand } from "./exec.js";
import { normalizeWorkspaceRelative } from "./supervisor-logic.js";

export async function resolveContainerWorkspacePath(container: Docker.Container, value: string) {
  const resolved = await resolveManagedHomePath(
    value,
    async (argv) => (await runContainerCommand(container, argv, { timeoutMs: 5_000 })).code,
  );
  const relative =
    managedHomePrefix(resolved) === "/home/rakazo"
      ? resolved.slice("/home/rakazo".length)
      : resolved;
  return normalizeWorkspaceRelative(relative);
}
