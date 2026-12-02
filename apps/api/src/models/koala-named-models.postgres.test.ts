import { createRouterClient } from "@orpc/server";
import {
  koalaPickerAdmits,
  listAvailablePiCatalog,
  selectedOrganizationModelConnection,
} from "@rakazo/adapters";
import { modelSupportsRole } from "@rakazo/contracts";
import { koalaResourcePermissions, withKoalaAccessSubject } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";

describe.skipIf(process.env.VERIFY_DATABASE !== "1")("Modelli aziendali concessi per nome", () => {
  let fx: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  beforeAll(async () => {
    fx = await createKoalaUseFixture();
    await fx.owner.query('UPDATE spaces SET "isDefault"=true WHERE id=$1', [fx.id("space")]);
  }, 120_000);
  afterAll(async () => {
    vi.unstubAllEnvs();
    await fx?.cleanup();
  });
  it("espone solo il modello concesso e ritira una scelta salvata quando Koala esclude il modello", async () => {
    vi.stubEnv("KOALA_MODEL_PROVIDERS", "openai:api-key");
    vi.stubEnv("KOALA_MODEL_IDS", "");
    const ids = [
      ...new Set(
        listAvailablePiCatalog({ openai: "api_key" })
          .filter(
            (row) =>
              row.provider === "openai" &&
              !row.placeholder &&
              modelSupportsRole(row, "main") &&
              koalaPickerAdmits(row.provider, row.id, ["api-key"]),
          )
          .map((row) => row.id),
      ),
    ];
    const [a, b] = ids;
    if (!a || !b) throw new Error("Per la prova servono due modelli del catalogo Koala.");
    const scope = { spaceId: fx.id("space"), userId: fx.id("M") };
    const owner = { ...scope, userId: fx.id("T") };
    const cid = fx.id("shared-key");
    await fx.owner.query(
      'INSERT INTO organization_model_connections (id,"organizationId",provider,"modelId","enabledModelIds",label,"secretId",ciphertext) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      [cid, scope.spaceId, "openai", b, [a], "Prova aziendale", "fittizio", "fittizio"],
    );
    const service = koalaResourcePermissions(fx.db);
    const resource = (await service.list(owner)).resources.find(
      (row) => row.kind === "model" && row.label === "Prova aziendale · " + a,
    )!;
    await service.change(owner, {
      kind: "model",
      resource: resource.resource,
      recipient: "person",
      who: scope.userId,
      allow: true,
    });
    const secrets = { load: vi.fn(async () => "chiave-di-prova-inventata") };
    const client = (person: typeof scope) =>
      createRouterClient(
        createRouter({ prisma: fx.db, secrets, env: {} } as unknown as RouterDeps),
        {
          context: {
            actor: { ...person, email: "persona@example.test", isDeploymentOwner: false },
            sessionId: "modelli-inventati",
          },
        },
      );
    const api = client(scope);
    const admin = client(owner);
    expect((await api.models.list()).map((row) => row.id)).toEqual([a]);
    expect((await api.models.list({ purpose: "setup" })).map((row) => row.id)).toEqual([a]);
    const setup = await admin.models.list({ purpose: "setup" });
    expect(setup.some((row) => row.id === b)).toBe(true);
    const adminMenu = await admin.models.list();
    expect(adminMenu.every((row) => row.id === a || row.id === b)).toBe(true);
    expect(adminMenu.length).toBeLessThan(setup.length);
    const reference = "organization:" + cid;
    const available = () => api.models.organizationConnections.available();
    expect((await available()).modelOptions).toEqual([
      { id: cid, modelId: a, label: "Prova aziendale · " + a },
    ]);
    expect((await api.models.forRole({ role: "main" })).map((row) => row.id)).toEqual([a]);
    expect((await api.models.credentials()).map((row) => row.modelId)).toEqual([a]);
    expect(
      await selectedOrganizationModelConnection(fx.db, scope, reference, "openai", b),
    ).toBeNull();
    expect(
      await selectedOrganizationModelConnection(fx.db, scope, reference, "openai", a),
    ).toBeTruthy();
    await expect(
      api.models.organizationConnections.select({ id: cid, modelId: b }),
    ).rejects.toThrow();
    await api.models.organizationConnections.select({ id: cid, modelId: a });
    expect((await available()).selectedModelId).toBe(a);
    const role = {
      role: "main" as const,
      primary: { provider: "openai", modelId: a, credentialId: reference },
    };
    await api.models.setRole(role);
    expect((await api.models.role({ role: "main" })).primary).toMatchObject(role.primary);
    // Pause outside the write transaction, as when a secret store or the provider's catalog is slow.
    // The catalog already has the original grant. Revocation must still prevent the pending save.
    secrets.load.mockImplementationOnce(async () => {
      await withKoalaAccessSubject(owner, () =>
        service.change(owner, {
          kind: "model",
          resource: resource.resource,
          recipient: "person",
          who: scope.userId,
          allow: false,
        }),
      );
      return "chiave-di-prova-inventata";
    });
    await expect(api.models.setRole(role)).rejects.toThrow(/concessione|collegamento/i);
    await service.change(owner, {
      kind: "model",
      resource: resource.resource,
      recipient: "person",
      who: scope.userId,
      allow: true,
    });
    vi.stubEnv("KOALA_MODEL_IDS", b);
    expect((await available()).modelOptions).toEqual([]);
    expect(await api.models.forRole({ role: "main" })).toEqual([]);
    expect(await api.models.credentials()).toEqual([]);
    expect(
      await selectedOrganizationModelConnection(fx.db, scope, reference, "openai", a),
    ).toBeNull();
    await expect(
      api.models.organizationConnections.select({ id: cid, modelId: a }),
    ).rejects.toThrow();
    expect(
      (await service.list(owner)).grants.some((row) => row.resource === resource.resource),
    ).toBe(true);
  });
});
