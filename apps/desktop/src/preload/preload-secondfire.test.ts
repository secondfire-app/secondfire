import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import type { SecondfireDesktop } from "@secondfire/contracts";
import { expect, it, vi } from "vitest";

it("bridges required local speech separately", async () => {
  const invoke = vi.fn(async () => true);
  const exposeInMainWorld = vi.fn();
  const source = readFileSync(path.join(import.meta.dirname, "preload.cjs"), "utf8");
  vm.runInNewContext(source, {
    process: { platform: "darwin", argv: [], env: {} },
    window: { addEventListener: vi.fn() },
    require: () => ({ contextBridge: { exposeInMainWorld }, ipcRenderer: { invoke, on: vi.fn() } }),
  });

  const [, bridge] = exposeInMainWorld.mock.calls[0] as [string, SecondfireDesktop];
  await expect(bridge.speech?.startOnDevice?.("it-IT", 4)).resolves.toBe(true);
  expect(invoke).toHaveBeenCalledExactlyOnceWith("desktop.speech.startOnDevice", "it-IT", 4);
});
