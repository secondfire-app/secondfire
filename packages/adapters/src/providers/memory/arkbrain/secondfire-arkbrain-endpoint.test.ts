import { once } from "node:events";
import { mkdir, mkdtemp, realpath, rename, rm, symlink } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import * as z from "zod";
import { assertSafeRemoteUrl } from "../../../mcp/remote-mcp.js";
import { arkbrainClient, classifyArkbrainEndpoint } from "./arkbrain-client.js";

const unixUrl = (path: string) => `http+unix://${encodeURIComponent(path)}`;
const badRequest = { kind: "BAD_REQUEST" };

let directory: string;
let socket: string;
const server = createServer((request, response) => {
  response.setHeader("Content-Type", "application/json");
  response.end(JSON.stringify({ host: request.headers.host }));
});

beforeAll(async () => {
  directory = await mkdtemp(join(await realpath(tmpdir()), "ark-"));
  socket = join(directory, "ark.sock");
  await once(server.listen(socket), "listening");
});

afterAll(async () => {
  if (server.listening) await once(server.close(), "close");
  if (directory) await rm(directory, { recursive: true, force: true });
});

afterEach(() => vi.unstubAllEnvs());

it("contacts an allowed Unix socket with the localhost host header and no MCP flag", async () => {
  vi.stubEnv("MCP_ALLOW_PRIVATE_ENDPOINT", undefined);
  vi.stubEnv("KOALA_ARKBRAIN_ALLOWED_SOCKETS", `/run/fixture/another.sock, ${socket}`);
  const endpoint = await classifyArkbrainEndpoint(unixUrl(socket));
  expect(endpoint).toEqual({ base_url: unixUrl(socket), settings: {} });
  const request = await arkbrainClient(endpoint, "fixture");
  await expect(request("GET", "/v1/admin/tenant", z.object({ host: z.string() }))).resolves.toEqual(
    {
      host: "localhost",
    },
  );
});

it("refuses an unlisted socket at setup and on an existing link even with MCP enabled", async () => {
  vi.stubEnv("MCP_ALLOW_PRIVATE_ENDPOINT", "true");
  vi.stubEnv("KOALA_ARKBRAIN_ALLOWED_SOCKETS", `${socket}.other`);
  const base_url = unixUrl(socket);
  await expect(classifyArkbrainEndpoint(base_url)).rejects.toMatchObject(badRequest);
  await expect(arkbrainClient({ base_url, settings: {} }, "fixture")).rejects.toMatchObject(
    badRequest,
  );
});

it("refuses traversal even if the spelling appears in the allowlist", async () => {
  await mkdir(join(directory, "sub"));
  const traversal = `${directory}/sub/../ark.sock`;
  vi.stubEnv("KOALA_ARKBRAIN_ALLOWED_SOCKETS", `${socket},${traversal}`);
  await expect(classifyArkbrainEndpoint(unixUrl(traversal))).rejects.toMatchObject(badRequest);
});

it("refuses a symlink at the socket or in a parent directory", async () => {
  const alias = join(directory, "alias.sock");
  const parentAlias = join(directory, "alias-dir");
  await symlink(socket, alias);
  await symlink(directory, parentAlias);
  const throughParent = join(parentAlias, "ark.sock");
  vi.stubEnv("KOALA_ARKBRAIN_ALLOWED_SOCKETS", `${alias},${throughParent}`);
  await expect(classifyArkbrainEndpoint(unixUrl(alias))).rejects.toMatchObject(badRequest);
  await expect(classifyArkbrainEndpoint(unixUrl(throughParent))).rejects.toMatchObject(badRequest);
});

it("refuses an allowed path that exists but is not a socket", async () => {
  vi.stubEnv("KOALA_ARKBRAIN_ALLOWED_SOCKETS", directory);
  await expect(classifyArkbrainEndpoint(unixUrl(directory))).rejects.toMatchObject({
    ...badRequest,
    message: "The Arkbrain socket must exist at its configured path.",
  });
});

it("refuses a socket replaced by a symlink after the client was created", async () => {
  vi.stubEnv("KOALA_ARKBRAIN_ALLOWED_SOCKETS", socket);
  const endpoint = await classifyArkbrainEndpoint(unixUrl(socket));
  const request = await arkbrainClient(endpoint, "fixture");
  const moved = join(directory, "moved.sock");
  await rename(socket, moved);
  try {
    await symlink(moved, socket);
    await expect(request("GET", "/v1/admin/tenant", z.unknown())).rejects.toMatchObject(badRequest);
  } finally {
    await rm(socket, { force: true });
    await rename(moved, socket);
  }
});

it.each([
  ["http://localhost:8765", "http://127.0.0.1:8765"],
  ["http://[::1]:8765", "http://[::1]:8765"],
  ["https://127.0.0.1:1234", "https://127.0.0.1:1234"],
  ["https://192.168.10.11:8765", "https://192.168.10.11:8765"],
])("accepts %s only through its configured origin", async (input, origin) => {
  vi.stubEnv("MCP_ALLOW_PRIVATE_ENDPOINT", undefined);
  vi.stubEnv("KOALA_ARKBRAIN_ALLOWED_PRIVATE_URLS", origin);
  const endpoint = await classifyArkbrainEndpoint(input);
  expect(endpoint.base_url).toBe(origin);
  await expect(arkbrainClient(endpoint, "fixture")).resolves.toBeTypeOf("function");
});

it("keeps public HTTPS available without a private allowlist", async () => {
  vi.stubEnv("KOALA_ARKBRAIN_ALLOWED_PRIVATE_URLS", undefined);
  await expect(classifyArkbrainEndpoint("https://192.0.2.3")).resolves.toMatchObject({
    settings: { endpointTrust: "public" },
  });
});

it("refuses unlisted HTTP loopback even with MCP enabled", async () => {
  const base_url = "http://127.0.0.1:8765";
  vi.stubEnv("MCP_ALLOW_PRIVATE_ENDPOINT", "true");
  vi.stubEnv("KOALA_ARKBRAIN_ALLOWED_PRIVATE_URLS", undefined);
  await expect(classifyArkbrainEndpoint(base_url)).rejects.toMatchObject(badRequest);
  await expect(arkbrainClient({ base_url, settings: {} }, "fixture")).rejects.toMatchObject(
    badRequest,
  );
});

it("refuses a private hostname even when its exact origin appears in the allowlist", async () => {
  const origin = "https://localhost:8765";
  vi.stubEnv("KOALA_ARKBRAIN_ALLOWED_PRIVATE_URLS", origin);
  await expect(classifyArkbrainEndpoint(origin)).rejects.toMatchObject(badRequest);
});

it.each(["https://192.168.10.12:8765", "https://192.168.10.11:8766", "http://192.168.10.11:8765"])(
  "refuses private address %s outside the allowed origins even with MCP enabled",
  async (url) => {
    vi.stubEnv("MCP_ALLOW_PRIVATE_ENDPOINT", "true");
    vi.stubEnv("KOALA_ARKBRAIN_ALLOWED_PRIVATE_URLS", "https://192.168.10.11:8765");
    await expect(classifyArkbrainEndpoint(url)).rejects.toMatchObject(badRequest);
    await expect(arkbrainClient({ base_url: url, settings: {} }, "fixture")).rejects.toMatchObject(
      badRequest,
    );
  },
);

it("keeps an Arkbrain origin blocked for MCP unless MCP's own policy allows it", async () => {
  const origin = "https://192.168.10.11:8765";
  vi.stubEnv("MCP_ALLOW_PRIVATE_ENDPOINT", undefined);
  vi.stubEnv("KOALA_ARKBRAIN_ALLOWED_PRIVATE_URLS", origin);
  await expect(classifyArkbrainEndpoint(origin)).resolves.toMatchObject({ base_url: origin });
  await expect(assertSafeRemoteUrl(origin)).rejects.toThrow("Connector URL targets a private host");
  await expect(
    assertSafeRemoteUrl(origin, undefined, { allowPrivateEndpoint: true }),
  ).resolves.toBeInstanceOf(URL);
});
