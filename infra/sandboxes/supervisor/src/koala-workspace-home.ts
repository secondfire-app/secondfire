import {
  LEGACY_WORKSPACE_HOME,
  managedHomeAliasCommand,
  managedHomePrefix,
  resolveManagedHomePath,
} from "@rakazo/core/node/desktop-runtime";
import type Docker from "dockerode";
import { runContainerCommand } from "./exec.js";
import { normalizeWorkspaceRelative } from "./supervisor-logic.js";

const identityScript = "/opt/koala-desktop/identity-state.py";

export async function installContainerHomeAliases(container: Docker.Container) {
  const former = await runContainerCommand(container, [
    "/bin/sh",
    "-ec",
    'if [ -r "$1" ] && [ -L /home/.workspace ]; then exec /usr/bin/python3 -I "$1" aliases "$(/usr/bin/readlink -f /home/.workspace)"; fi',
    "workspace-home",
    identityScript,
  ]);
  if (former.code !== 0) throw new Error("Could not read the computer's previous home names");
  const names = former.stdout.trim();
  if (!names) return;
  const updated = await runContainerCommand(
    container,
    ["/usr/bin/python3", "-I", identityScript, "install-aliases", "/home", ...names.split("\n")],
    { user: "0:0", workingDir: "/", env: ["LD_PRELOAD="] },
  );
  if (updated.code !== 0) throw new Error("Could not restore the computer's previous home paths");
}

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
