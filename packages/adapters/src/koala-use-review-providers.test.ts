import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { promisify } from "node:util";
import type { ComputerRef, SandboxProvider } from "@rakazo/adapter-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfiguredSandbox } from "./computers/sandbox/configured-sandbox.js";
import { DesktopSandboxProvider } from "./providers/computer/desktop/desktop-sandbox.js";
import { FakeSandboxProvider } from "./providers/computer/fake/fake-sandbox.js";
import { HostAwareSandbox } from "./computers/sandbox/host-aware-sandbox.js";
import { koalaUseResolvePaths } from "./koala-use-files.js";

const context = {
  spaceId: "invented",
  userId: "invented",
  operationId: "review",
  traceId: "review",
  signal: AbortSignal.timeout(30_000),
};
const ref = {
  id: "invented",
  kind: "fake",
  providerRef: "invented",
  botId: "invented",
} as ComputerRef;
const workspace = {
  botId: "invented",
  computerMode: "dedicated" as const,
  computer: async () => ref,
  context,
};
describe("Koala review: provider path resolution", () => {
  let root: string;
  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });
  it.each(["configured", "host-aware"])("%s forwards the native resolver", async (wrapper) => {
    const native = new FakeSandboxProvider();
    const resolve = vi.spyOn(native, "koalaResolveWorkspacePaths");
    const execute = vi.spyOn(native, "execute");
    const provider =
      wrapper === "configured"
        ? new ConfiguredSandbox(native, async () => ({ provider: "fake", settings: null }))
        : new HostAwareSandbox(native, native, async () => false);
    expect(await koalaUseResolvePaths(provider, workspace, ["report.txt"])).toEqual(["report.txt"]);
    expect(resolve).toHaveBeenCalledOnce();
    expect(execute).not.toHaveBeenCalled();
  });
  it("uses native filesystem resolution without running a host command", async () => {
    root = await mkdtemp(
      "/Users/matteolavoro/orca/artifacts/koala-manager/accessi-tappa3-20261117/revisione/native-",
    );
    await mkdir(`${root}/.koala-use/chats/other`, { recursive: true });
    await symlink(`${root}/.koala-use/chats/other`, `${root}/linked`);
    const provider = new DesktopSandboxProvider();
    const execute = vi.spyOn(provider, "execute").mockImplementation(() => {
      throw new Error("Host execution forbidden in this test");
    });
    const computer = { ...ref, kind: "desktop", providerRef: root } as ComputerRef;
    expect(
      await koalaUseResolvePaths(provider, { ...workspace, computer: async () => computer }, [
        "linked/future.txt",
      ]),
    ).toEqual([".koala-use/chats/other/future.txt"]);
    expect(execute).not.toHaveBeenCalled();
  });
  it("does not require Python for common file requests", async () => {
    const provider = {
      execute: async function* (_computer: unknown, request: { argv: string[] }) {
        expect(request.argv[0]).not.toBe("python3");
        yield { type: "stdout", data: "yreport.txt\0" };
        yield { type: "exit", code: 0 };
      },
    } as unknown as SandboxProvider;
    expect(
      await koalaUseResolvePaths(
        provider,
        { ...workspace, computer: async () => ({ ...ref, kind: "docker" }) },
        ["report.txt"],
        { common: true },
      ),
    ).toEqual(["report.txt"]);
  });
  it("reports a missing private resolver explicitly", async () => {
    const provider = {
      execute: async function* () {
        yield { type: "stderr", data: "python3: not found" };
        yield { type: "exit", code: 127 };
      },
    } as unknown as SandboxProvider;
    await expect(
      koalaUseResolvePaths(
        provider,
        { ...workspace, computer: async () => ({ ...ref, kind: "docker" }) },
        ["report.txt"],
      ),
    ).rejects.toThrow("Private file isolation");
  });
  it("rejects a provider executing the resolver outside its workspace root", async () => {
    root = await mkdtemp(
      "/Users/matteolavoro/orca/artifacts/koala-manager/accessi-tappa3-20261117/revisione/wrong-root-",
    );
    await mkdir(`${root}/wrong`);
    const provider = {
      environment: async () => ({ home: root, platform: "test", shell: "test" }),
      execute: async function* (_computer: unknown, request: { argv: string[] }) {
        try {
          const result = await promisify(execFile)("/usr/bin/python3", request.argv.slice(1), {
            cwd: `${root}/wrong`,
          });
          yield { type: "stdout", data: result.stdout };
          yield { type: "exit", code: 0 };
        } catch {
          yield { type: "exit", code: 42 };
        }
      },
    } as unknown as SandboxProvider;
    await expect(koalaUseResolvePaths(provider, workspace, ["report.txt"])).rejects.toThrow(
      "workspace root",
    );
  });
});
