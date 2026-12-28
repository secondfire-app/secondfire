import type {
  AdapterContext,
  AgentHomeStore,
  ComputerRef,
  SandboxProvider,
} from "@secondfire/adapter-kit";
import {
  HOME_NAME_FILES,
  HOME_PATH_FILES,
  managedHomeAliasCommand,
  managedHomePrefix,
  resolveManagedHomePath,
} from "@secondfire/core/node/desktop-runtime";

const imageKinds = new Set(["docker", "kubernetes", "incus", "exe", "local-vm", "railway"]);

export async function resolveComputerHomePath(
  sandbox: Pick<SandboxProvider, "execute">,
  computer: ComputerRef,
  value: string,
  context: AdapterContext,
): Promise<string> {
  if (!imageKinds.has(computer.kind)) return value;
  return resolveManagedHomePath(value, async (prefix) => {
    const argv = managedHomeAliasCommand(prefix);
    for await (const event of sandbox.execute(computer, { argv, timeoutMs: 5_000 }, context)) {
      if (event.type === "exit") return event.code === 0;
    }
    return false;
  });
}

/** The path under `workspace` when it may start with a renamed home, to check it before a wake. */
export function possibleHomePath(path: string, workspace: string): string {
  const home = managedHomePrefix(path);
  return home ? workspace + path.slice(home.length) : path;
}

export async function resolveSavedComputerHomePath(
  home: AgentHomeStore,
  homeKey: string,
  value: string,
  context: AdapterContext,
): Promise<string> {
  return resolveManagedHomePath(value, async (prefix) => {
    const read = (file: string, maxBytes: number) =>
      home.readFile(homeKey, file, context, { maxBytes }).catch(() => "");
    const name = prefix.slice("/home/".length);
    for (const file of HOME_NAME_FILES)
      if ((await read(file, 16_384)).split("\n").includes(name)) return true;
    for (const file of HOME_PATH_FILES) if ((await read(file, 64)) === prefix) return true;
    return false;
  });
}
