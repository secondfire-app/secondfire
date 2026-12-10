import { gatewayRouteLocation } from "@rakazo/koala-pilot/runtime";
import { describe, expect, it, vi } from "vitest";
import { withOrganizationModelLocation } from "../../../models/koala-model-location.js";
import { parseModelSecret } from "../../../models/model-secret.js";
import { classifyArkbrainEndpoint } from "./arkbrain-client.js";
import { agentGrants } from "./arkbrain-directory.js";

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
  it("requires HTTPS before resolving an endpoint", async () => {
    await expect(classifyArkbrainEndpoint("http://127.0.0.1:1234")).rejects.toThrow("HTTPS");
  });
  it("keeps a legacy connection external and round-trips an organization declaration", () => {
    const key = "test-key-not-a-secret";
    expect(parseModelSecret(key)).not.toHaveProperty("modelLocation");
    expect(parseModelSecret(withOrganizationModelLocation(key, "local"))).toMatchObject({
      modelLocation: "local",
    });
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
