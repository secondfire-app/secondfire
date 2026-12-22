import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { createUserDeviceAccess, saveDeviceConsent } from "./user-device.js";

it.each(["storage", "encrypt", "session", "network", "refused"] as const)(
  "keeps access off after %s and retries on the next click",
  async (failure) => {
    const origin = "https://server.example.test";
    const userDataDir = await mkdtemp(path.join(tmpdir(), "pairing-"));
    let failed = true;
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      if (init.method === "DELETE") return new Response(null, { status: 204 });
      if (failed && failure === "network") throw new Error("private");
      if (failed && failure !== "encrypt")
        return new Response(null, { status: failure === "session" ? 401 : 403 });
      return Response.json({ deviceId: "device-1", token: "device-token" });
    });
    const access = createUserDeviceAccess({
      userDataDir,
      cipher: {
        available: async () => !(failed && failure === "storage"),
        encrypt: async () => {
          if (failed) throw new Error("private");
          return Buffer.from("sealed");
        },
        decrypt: async () => "",
      },
      device: async () => ({ name: "Test", platform: "darwin" }),
      confirm: async () => true,
      serverHeaders: () => ({}),
      fetch,
      connect: () => ({ close() {}, cancelAll() {} }),
    });
    try {
      await saveDeviceConsent(userDataDir, origin, { consent: "declined", userId: null });
      await access.select(origin);
      const reason = failure === "encrypt" ? "storage" : failure;
      await expect(access.setAllowed(origin, true)).rejects.toMatchObject({
        reason,
        message: reason,
      });
      expect(access.state(origin)?.allowed).toBe(false);
      expect(await readdir(path.join(userDataDir, "devices"))).toEqual([
        expect.stringMatching(/\.consent\.json$/),
      ]);
      if (failure === "storage") expect(fetch).not.toHaveBeenCalled();
      if (failure === "encrypt") expect(fetch.mock.calls.at(-1)?.[1].method).toBe("DELETE");
      failed = false;
      await access.setAllowed(origin, true);
      expect(access.state(origin)?.allowed).toBe(true);
    } finally {
      access.close();
      await rm(userDataDir, { recursive: true, force: true });
    }
  },
);
