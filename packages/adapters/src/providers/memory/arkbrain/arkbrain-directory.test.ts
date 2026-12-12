import { ClientError } from "@rakazo/core";
import { gatewayRouteLocation } from "@rakazo/koala-pilot/runtime";
import { describe, expect, it, vi } from "vitest";
import { withOrganizationModelLocation } from "../../../models/koala-organization-model-location.js";
import { parseModelSecret, serializeModelSecret } from "../../../models/model-secret.js";
import { classifyArkbrainEndpoint } from "./arkbrain-client.js";
import { agentGrants } from "./arkbrain-directory.js";
import { memoryTurnLocation, organizationMemoryAgentLocation } from "./arkbrain-location.js";

describe("Arkbrain turn boundaries", () => {
  it("uses only the group scope in a shared room and permits private proposals", () => {
    expect(agentGrants("external", true, "group")).toEqual({
      model_location: "external",
      max_sensitivity: 0,
      read_scope_ids: ["group"],
      propose_scope_ids: [],
      write_scope_ids: ["group"],
    });
    expect(agentGrants("local", true, "group", "person")).toEqual({
      model_location: "local",
      max_sensitivity: null,
      read_scope_ids: ["person", "group"],
      propose_scope_ids: ["group"],
      write_scope_ids: ["person"],
    });
  });
  it("keeps HTTPS support for a loopback endpoint", async () => {
    await expect(classifyArkbrainEndpoint("https://127.0.0.1:1234")).resolves.toMatchObject({
      base_url: "https://127.0.0.1:1234",
    });
  });
  it("accepts local and enclave declarations only for OpenAI-compatible connections", () => {
    const key = "test-key-not-a-secret";
    const endpoint = serializeModelSecret({
      kind: "openai_compatible",
      baseUrl: "https://models.example.test",
    });
    for (const location of ["local", "enclave"] as const) {
      expect(() => withOrganizationModelLocation(key, location)).toThrow(ClientError);
      expect(parseModelSecret(withOrganizationModelLocation(endpoint, location))).toMatchObject({
        modelLocation: location,
      });
    }
    expect(withOrganizationModelLocation(key, "external")).toBe(key);
    expect(parseModelSecret(key)).not.toHaveProperty("modelLocation");
  });

  it("considers the computer primary and backups before the computer model is pinned", async () => {
    const local = { provider: "local", modelId: "company", credentialId: "org:local-test" };
    const external = { provider: "openai", modelId: "hosted", credentialId: "org:external-test" };
    const turn = {
      main: async () => "local" as const,
      backups: [local],
      location: async (provider: string) =>
        provider === "local" ? ("local" as const) : ("external" as const),
      resumed: false,
    };
    await expect(
      memoryTurnLocation({ ...turn, computer: async () => ({ primary: external, backups: [] }) }),
    ).resolves.toBe("external");
    await expect(
      memoryTurnLocation({
        ...turn,
        computer: async () => ({ primary: local, backups: [external] }),
      }),
    ).resolves.toBe("external");
    await expect(
      memoryTurnLocation({ ...turn, computer: async () => ({ primary: local, backups: [local] }) }),
    ).resolves.toBe("local");
    await expect(
      memoryTurnLocation({
        ...turn,
        computer: async () => ({ primary: { ...local, credentialId: undefined }, backups: [] }),
      }),
    ).resolves.toBe("external");
    await expect(
      memoryTurnLocation({
        ...turn,
        computer: async () => {
          throw new Error("unreadable");
        },
      }),
    ).resolves.toBe("external");
  });

  it.each(["local", "enclave", "external"] as const)(
    "checks the pinned model and the backups on a resumed %s turn",
    async (location) => {
      const backup = { provider: "openai", modelId: "backup", credentialId: "org:backup-test" };
      const pinnedComputer = {
        provider: "openai",
        id: "computer",
        connectionId: "org:screen-test",
      };
      const turn = {
        main: async () => location,
        backups: [backup],
        computer: async () => {
          throw new Error("This turn already has a pinned computer model");
        },
        pinnedComputer,
        location: async () => location,
        resumed: true,
      };
      await expect(memoryTurnLocation(turn)).resolves.toBe(location);
      await expect(
        memoryTurnLocation({
          ...turn,
          location: async (_provider, id) => (id === backup.modelId ? "external" : location),
        }),
      ).resolves.toBe("external");
      await expect(
        memoryTurnLocation({
          ...turn,
          location: async (_provider, id) => (id === pinnedComputer.id ? "external" : location),
        }),
      ).resolves.toBe("external");
    },
  );

  it("preserves verified local and enclave locations when choosing a key", () => {
    expect(organizationMemoryAgentLocation("local")).toBe("local");
    expect(organizationMemoryAgentLocation("enclave")).toBe("enclave");
    for (const location of [undefined, "external"] as const) {
      expect(organizationMemoryAgentLocation(location)).toBe("external");
    }
  });

  it("rechecks every gateway backup, including changes and cycles", () => {
    const route = {
      label: "Cedro",
      provider: "local",
      method: "consumption",
      upstream: "http://127.0.0.1:4011/v1",
      upstreamModel: "cedro",
      location: "local",
    };
    try {
      vi.stubEnv("RAKAZO_LOCAL_MODELS", "cedro,pino,abete");
      vi.stubEnv(
        "KOALA_GATEWAY_MODELS",
        JSON.stringify({
          cedro: { ...route, backup: "pino" },
          pino: { ...route, backup: "abete" },
          abete: route,
        }),
      );
      expect(gatewayRouteLocation("cedro")).toBe("local");
      vi.stubEnv(
        "KOALA_GATEWAY_MODELS",
        JSON.stringify({
          cedro: { ...route, backup: "pino" },
          pino: { ...route, backup: "abete" },
        }),
      );
      expect(gatewayRouteLocation("cedro")).toBe("external");
      vi.stubEnv(
        "KOALA_GATEWAY_MODELS",
        JSON.stringify({
          cedro: { ...route, backup: "pino" },
          pino: { ...route, location: "external" },
        }),
      );
      expect(gatewayRouteLocation("cedro")).toBe("external");
      vi.stubEnv(
        "KOALA_GATEWAY_MODELS",
        JSON.stringify({
          cedro: { ...route, backup: "pino" },
          pino: { ...route, backup: "cedro" },
        }),
      );
      expect(gatewayRouteLocation("cedro")).toBe("external");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
