import {
  LEGACY_WORKSPACE_HOME,
  managedHomeAliasCommand,
  managedHomePrefix,
  resolveManagedHomePath,
} from "@secondfire/core/node/desktop-runtime";
import type Docker from "dockerode";
import { runContainerCommand } from "./exec.js";
import { normalizeWorkspaceRelative } from "./supervisor-logic.js";

// compat-shim(after v0.40.0): an older image keeps the script under the former folder name.
const identityScripts = [
  "/opt/secondfire-desktop/identity-state.py",
  "/opt/koala-desktop/identity-state.py",
];
const findScript = 'script=$1; [ -r "$script" ] || script=$2; shift 2;';

export async function installContainerHomeAliases(container: Docker.Container) {
  const former = await runContainerCommand(container, [
    "/bin/sh",
    "-ec",
    `${findScript} if [ -r "$script" ] && [ -L /home/.workspace ]; then exec /usr/bin/python3 -I "$script" aliases "$(/usr/bin/readlink -f /home/.workspace)"; fi`,
    "workspace-home",
    ...identityScripts,
  ]);
  if (former.code !== 0) throw new Error("Could not read the computer's previous home names");
  const names = former.stdout.trim();
  if (!names) return;
  const updated = await runContainerCommand(
    container,
    [
      "/bin/sh",
      "-ec",
      `${findScript} exec /usr/bin/python3 -I "$script" install-aliases /home "$@"`,
      "workspace-home",
      ...identityScripts,
      ...names.split("\n"),
    ],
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
