import { createRouterClient } from "@orpc/server";
import type { KoalaModelGateway } from "@rakazo/adapters";
import {
  companyVoiceChoices,
  createVoiceProvider,
  EncryptedSecretStore,
  resolveCompanyVoice,
} from "@rakazo/adapters";
import { koalaResourcePermissions, runAsTenant } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";
import { loadVoiceCredential } from "./voice.js";

describe.skipIf(process.env.VERIFY_DATABASE !== "1")("Voce locale e aziendale", () => {
  let fx: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  beforeAll(async () => {
    fx = await createKoalaUseFixture();
  }, 120_000);
  afterAll(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await fx?.cleanup();
  });

  it("ferma le chiavi salvate e accetta solo il modello concesso, anche all’agente e al momento dell’invio", async () => {
    vi.stubEnv("KOALA_MODEL_PROVIDERS", "");
    vi.stubEnv("KOALA_MODEL_IDS", "");
    const scope = { userId: fx.id("M"), spaceId: fx.id("space") };
    const owner = { ...scope, userId: fx.id("T") };
    await fx.owner.query('UPDATE spaces SET "isDefault"=true WHERE id=$1', [scope.spaceId]);
    const secrets = new EncryptedSecretStore("chiave-inventata-per-voce");
    const context = {
      ...scope,
      signal: new AbortController().signal,
      traceId: "voce",
      operationId: "voce",
    };
    const store = vi.spyOn(secrets, "load");
    const deps = { prisma: fx.db, secrets, env: {}, events: { publishSpaceChange: vi.fn() } };
    const client = createRouterClient(createRouter(deps as unknown as RouterDeps), {
      context: {
        actor: { ...scope, email: "voce@example.test", isDeploymentOwner: false },
        sessionId: "voce",
      },
    });
    const old = await secrets.put("solo-dati-inventati", context);
    await fx.owner.query(
      "INSERT INTO secrets (id,\"userId\",kind,ciphertext) VALUES ($1,$2,'voice',$3)",
      [old.id, scope.userId, old.ciphertext],
    );
    const oldId = fx.id("old-voice");
    await fx.owner.query(
      'INSERT INTO user_voice_credentials (id,"userId",provider,"secretId","updatedAt") VALUES ($1,$2,\'xai\',$3,now())',
      [oldId, scope.userId, old.id],
    );
    await fx.owner.query(
      'INSERT INTO user_voice_preferences ("userId","credentialId","isDefault","voiceId","updatedAt") VALUES ($1,$2,true,\'eve\',now())',
      [scope.userId, oldId],
    );
    expect(await client.voice.credentials()).toEqual([]);
    await expect(client.voice.status()).resolves.toMatchObject({ configured: false });
    expect(await runAsTenant(scope, () => loadVoiceCredential(deps, scope))).toBeNull();
    await expect(runAsTenant(scope, () => loadVoiceCredential(deps, scope, "xai"))).rejects.toThrow(
      /azienda/,
    );
    await expect(
      client.voice.connect({ provider: "xai", apiKey: "nuova-chiave-inventata" }),
    ).rejects.toThrow(/azienda/);
    await expect(
      client.voice.connect({
        provider: "openai-compatible",
        apiKey: "",
        baseUrl: "https://esempio.invalid",
        sttApiKey: "inventata",
      }),
    ).rejects.toThrow(/azienda/);
    expect(store).not.toHaveBeenCalled();
    const material = await secrets.put("segreto-aziendale-inventato", context);
    const cid = fx.id("voice-company");
    await fx.owner.query(
      'INSERT INTO organization_model_connections (id,"organizationId",provider,"modelId","enabledModelIds",label,"secretId",ciphertext) VALUES ($1,$2,\'xai\',\'tts\',$3,$4,$5,$6)',
      [
        cid,
        scope.spaceId,
        ["grok-voice-transcribe-2.0"],
        "Voce inventata",
        material.id,
        material.ciphertext,
      ],
    );
    const permissions = koalaResourcePermissions(fx.db);
    const resource = (await permissions.list(owner)).resources.find(
      (row) => row.kind === "model" && row.label === "Voce inventata · tts",
    )!.resource;
    const grant = {
      kind: "model" as const,
      resource,
      recipient: "person" as const,
      who: scope.userId,
    };
    await permissions.change(owner, { ...grant, allow: true });
    const choices = await companyVoiceChoices(fx.db, scope, "xai");
    expect(choices.map((c) => c.model)).toEqual(["tts"]);
    const choice = choices[0]!;
    expect(choice.id).toBe(resource.slice("model:".length));
    const picked = await client.voice.connect({
      provider: "xai",
      apiKey: "",
      modelCredentialId: choice.id,
      voiceId: "eve",
    });
    expect(picked).toMatchObject({
      hasKey: false,
      modelCredentialId: choice.id,
      speechModel: "tts",
    });
    const identify = { prisma: fx.db, secretStore: secrets };
    await expect(
      resolveCompanyVoice(identify, scope, "xai", choice.id, "transcribe"),
    ).rejects.toThrow(/azienda/);
    await expect(
      resolveCompanyVoice(
        identify,
        { ...scope, botId: fx.id("bot") },
        "xai",
        choice.id,
        "synthesize",
      ),
    ).rejects.toThrow(/azienda/);
    const voice = await resolveCompanyVoice(identify, scope, "xai", choice.id, "synthesize");
    const fetch = vi.fn(
      async () =>
        new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "audio/mpeg" } }),
    );
    vi.stubGlobal("fetch", fetch);
    // Revocation while the gateway records its decision must precede the actual transport.
    const gateway = {
      call: async (_: unknown, send: () => Promise<unknown>) => {
        await permissions.change(owner, { ...grant, allow: false });
        return send();
      },
    } as unknown as KoalaModelGateway;
    await expect(
      createVoiceProvider("xai", { gateway, companyVoice: voice }).synthesize(
        {
          text: "prova inventata",
          apiKey: voice.apiKey,
          voiceId: "eve",
          model: "tts",
          signal: context.signal,
        },
        context,
      ),
    ).rejects.toThrow(/azienda/);
    expect(fetch).not.toHaveBeenCalled();
    expect((await client.voice.credentials()).length).toBe(0);
    expect(store.mock.calls.some(([, id]) => id === old.id)).toBe(false);
  });
});
