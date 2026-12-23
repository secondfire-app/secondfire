import { readFile } from "node:fs/promises";
import { expect, it, vi } from "vitest";
import { arkbrainClient, arkbrainTenant, classifyArkbrainEndpoint } from "./arkbrain-client.js";

const socket =
  process.env.SECONDFIRE_TEST_ARKBRAIN_SOCKET ?? process.env.KOALA_TEST_ARKBRAIN_SOCKET;
const keyFile =
  process.env.SECONDFIRE_TEST_ARKBRAIN_KEY_FILE ?? process.env.KOALA_TEST_ARKBRAIN_KEY_FILE;

it.skipIf(!socket || !keyFile)(
  "reads the tenant from a real Arkbrain over its Unix socket",
  async () => {
    vi.stubEnv("MCP_ALLOW_PRIVATE_ENDPOINT", undefined);
    vi.stubEnv("KOALA_ARKBRAIN_ALLOWED_SOCKETS", socket);
    try {
      const endpoint = await classifyArkbrainEndpoint(`http+unix://${encodeURIComponent(socket!)}`);
      const adminKey = (await readFile(keyFile!, "utf8")).trim();
      const refused = await arkbrainClient(endpoint, "0".repeat(43));
      await expect(refused("GET", "/v1/admin/tenant", arkbrainTenant)).rejects.toMatchObject({
        status: 401,
      });
      const admin = await arkbrainClient(endpoint, adminKey);
      await expect(admin("GET", "/v1/admin/tenant", arkbrainTenant)).resolves.toMatchObject({
        tenant_id: expect.any(String),
        enclave_allowed: false,
      });
    } finally {
      vi.unstubAllEnvs();
    }
  },
);
