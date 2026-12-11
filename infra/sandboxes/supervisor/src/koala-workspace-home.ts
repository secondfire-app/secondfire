import {
  LEGACY_WORKSPACE_HOME,
  managedHomeAliasCommand,
  managedHomePrefix,
  resolveManagedHomePath,
} from "@rakazo/core/node/desktop-runtime";
import type Docker from "dockerode";
import { runContainerCommand } from "./exec.js";
import { normalizeWorkspaceRelative } from "./supervisor-logic.js";

export async function resolveContainerWorkspacePath(container: Docker.Container, value: string) {
  const resolved = await resolveManagedHomePath(
    value,
    async (prefix) =>
      (await runContainerCommand(container, managedHomeAliasCommand(prefix), { timeoutMs: 5_000 }))
        .code === 0,
  );
  const relative =
    managedHomePrefix(resolved) === LEGACY_WORKSPACE_HOME
      ? resolved.slice(LEGACY_WORKSPACE_HOME.length)
      : resolved;
  return normalizeWorkspaceRelative(relative);
}
