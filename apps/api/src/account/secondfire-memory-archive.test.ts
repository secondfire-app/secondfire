import type { Actor } from "@secondfire/contracts";
import { unzipSync } from "fflate";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { mountOrganizationMemory } from "../routes/secondfire-organization-memory.js";
import { handleHttpError } from "../rpc-errors.js";
import { zipSecondfireMemoryArchive } from "./secondfire-memory-archive.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it("returns the Arkbrain JSON and Italian README as a private ZIP download", async () => {
  const data = { person_id: "invented", data: { events: [{ body: "An invented reminder" }] } };
  async function* exports() {
    yield { path: "person.json", data };
  }
  const response = await zipSecondfireMemoryArchive(
    exports(),
    "person",
    new AbortController().signal,
  );
  expect(response.headers.get("content-disposition")).toContain("secondfire-memory-person.zip");
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
  const decoder = new TextDecoder();
  expect(Object.keys(files)).toEqual(["LEGGIMI.txt", "person.json"]);
  expect(decoder.decode(files["LEGGIMI.txt"])).toContain("Archivio della memoria");
  expect(JSON.parse(decoder.decode(files["person.json"]))).toEqual(data);
});

describe("organization memory archive routes", () => {
  const organizationId = "org-fixture";
  const spaceId = "space-fixture";
  const groupId = "11111111-1111-4111-8111-111111111111";
  const groupScopeId = "22222222-2222-4222-8222-222222222222";
  const remoteSpaceId = "33333333-3333-4333-8333-333333333333";
  const personId = "44444444-4444-4444-8444-444444444444";
  const personScopeId = "55555555-5555-4555-8555-555555555555";
  const tenantId = "66666666-6666-4666-8666-666666666666";
  const secretPayload = "Sensitive archive secret payload";

  const actors: Record<"owner" | "member" | "guest", Actor> = {
    owner: { userId: "owner-user", spaceId, email: "owner@example.test", isDeploymentOwner: false },
    member: {
      userId: "member-user",
      spaceId,
      email: "member@example.test",
      isDeploymentOwner: false,
    },
    guest: { userId: "guest-user", spaceId, email: "guest@example.test", isDeploymentOwner: false },
  };

  function archiveApp(role: "owner" | "member" | "guest", status: "active" | "off" = "active") {
    vi.restoreAllMocks();
    vi.stubEnv("KOALA_PILOT", "1");
    vi.stubEnv("KOALA_ARKBRAIN_ALLOWED_PRIVATE_URLS", "http://127.0.0.1");
    const remoteFetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes(`/v1/admin/groups/${groupId}/export`))
        return Response.json({ group_id: groupId, data: { note: secretPayload } });
      if (url.includes(`/v1/admin/people/${personId}/export`))
        return Response.json({ person_id: personId, data: { note: secretPayload } });
      return new Response("Not Found", { status: 404 });
    });

    const queryRaw = async (sql: TemplateStringsArray) => {
      const query = sql.join("?");
      if (query.includes("FROM member m"))
        return role === "guest" ? [] : [{ id: organizationId, role }];
      if (query.includes("FROM spaces s")) return role === "guest" ? [] : [{ id: organizationId }];
      if (query.includes("FROM secondfire_organization_memory_connections"))
        return status === "active"
          ? [
              {
                organization_id: organizationId,
                provider: "arkbrain",
                base_url: "http://127.0.0.1",
                tenant_id: tenantId,
                status: "active",
                revision: 1n,
                retry_after: null,
                synced_revision: 1n,
                secret_id: "secret-fixture",
                settings: {},
              },
            ]
          : [];
      if (query.includes("SELECT remote_id AS id FROM secondfire_organization_memory_links"))
        return [{ id: personId }];
      if (query.includes("FROM secondfire_organization_memory_links"))
        return [
          {
            kind: "group",
            space_id: spaceId,
            user_id: "",
            remote_id: groupId,
            scope_id: groupScopeId,
            remote_space_id: remoteSpaceId,
          },
          {
            kind: "person",
            space_id: "",
            user_id: actors[role].userId,
            remote_id: personId,
            scope_id: personScopeId,
            remote_space_id: null,
          },
        ];
      if (query.includes("pg_advisory_xact_lock")) return [{ lock: "" }];
      return [];
    };

    const prisma = {
      $queryRaw: queryRaw,
      $transaction: async <T>(fn: (tx: { $queryRaw: typeof queryRaw }) => Promise<T>) =>
        fn({ $queryRaw: queryRaw }),
      secret: {
        findFirstOrThrow: async () => ({ ciphertext: "sealed-fixture-key" }),
      },
    };
    const deps = {
      prisma,
      secrets: { load: async () => "fixture-admin-key" },
      env: { webOrigin: "http://127.0.0.1:5173" },
    } as unknown as RouterDeps;

    const app = new Hono();
    app.onError(handleHttpError);
    mountOrganizationMemory(app, deps, async () => actors[role]);
    return { app, remoteFetch };
  }

  it("returns the organization ZIP archive to the organization owner", async () => {
    const { app, remoteFetch } = archiveApp("owner");
    const response = await app.request("/api/secondfire/organization-memory/archive/organization");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/zip");
    expect(response.headers.get("content-disposition")).toContain(
      "secondfire-memory-organization.zip",
    );
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    const decoder = new TextDecoder();
    expect(Object.keys(files)).toEqual([
      "LEGGIMI.txt",
      `spaces/${groupId}.json`,
      `people/${personId}.json`,
    ]);
    expect(JSON.parse(decoder.decode(files[`spaces/${groupId}.json`]))).toEqual({
      group_id: groupId,
      data: { note: secretPayload },
    });
    expect(JSON.parse(decoder.decode(files[`people/${personId}.json`]))).toEqual({
      person_id: personId,
      data: { note: secretPayload },
    });
    expect(remoteFetch).toHaveBeenCalledTimes(2);
  });

  it("refuses the organization archive to a member with HTTP 403 and no archive leak", async () => {
    const { app, remoteFetch } = archiveApp("member");
    const response = await app.request("/api/secondfire/organization-memory/archive/organization");

    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-disposition")).toBeNull();
    expect(response.headers.get("content-type")).not.toContain("application/zip");
    const text = await response.text();
    expect(text).not.toContain(secretPayload);
    expect(text).not.toContain("LEGGIMI");
    expect(text.startsWith("PK")).toBe(false);
    expect(JSON.parse(text)).toEqual({
      error: "Only the organization owner can manage Arkbrain.",
      code: "FORBIDDEN",
    });
    expect(remoteFetch).not.toHaveBeenCalled();
  });

  it("returns the personal ZIP archive to a member and refuses a guest with HTTP 403", async () => {
    const allowed = archiveApp("member");
    const ok = await allowed.app.request("/api/secondfire/organization-memory/archive/person");
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-disposition")).toContain("secondfire-memory-person.zip");
    const files = unzipSync(new Uint8Array(await ok.arrayBuffer()));
    expect(Object.keys(files)).toEqual(["LEGGIMI.txt", "person.json"]);

    const denied = archiveApp("guest");
    const forbidden = await denied.app.request(
      "/api/secondfire/organization-memory/archive/person",
    );
    expect(forbidden.status).toBe(403);
    expect(forbidden.headers.get("cache-control")).toBe("private, no-store");
    expect(forbidden.headers.get("content-disposition")).toBeNull();
    const text = await forbidden.text();
    expect(text).not.toContain(secretPayload);
    expect(text).not.toContain("LEGGIMI");
    expect(JSON.parse(text)).toEqual({
      error: "Personal memory is unavailable.",
      code: "FORBIDDEN",
    });
    expect(denied.remoteFetch).not.toHaveBeenCalled();
  });

  it("translates ClientError statuses on disconnected archives and owner settings", async () => {
    const disconnected = archiveApp("owner", "off");
    const missing = await disconnected.app.request(
      "/api/secondfire/organization-memory/archive/organization",
    );
    expect(missing.status).toBe(404);
    expect(disconnected.remoteFetch).not.toHaveBeenCalled();

    const memberSettings = archiveApp("member");
    const settingsResponse = await memberSettings.app.request(
      "/api/secondfire/organization-memory",
    );
    expect(settingsResponse.status).toBe(403);
    await expect(settingsResponse.json()).resolves.toEqual({
      error: "Only the organization owner can manage Arkbrain.",
      code: "FORBIDDEN",
    });
  });
});
