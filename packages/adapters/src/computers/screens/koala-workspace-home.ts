import type {
  AdapterContext,
  AgentHomeStore,
  ComputerRef,
  SandboxProvider,
} from "@rakazo/adapter-kit";
import { managedHomeAliasCommand, resolveManagedHomePath } from "@rakazo/core/node/desktop-runtime";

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

export async function resolveSavedComputerHomePath(
  home: AgentHomeStore,
  homeKey: string,
  value: string,
  context: AdapterContext,
): Promise<string> {
  return resolveManagedHomePath(value, async (prefix) => {
    const names = await home
      .readFile(homeKey, ".config/koala-desktop-home-names", context, {
        maxBytes: 16_384,
      })
      .catch(() => "");
    if (names.split("\n").includes(prefix.slice("/home/".length))) return true;
    const legacy = await home
      .readFile(homeKey, ".config/koala-desktop-home", context, {
        maxBytes: 64,
      })
      .catch(() => "");
    return legacy === prefix;
  });
}
