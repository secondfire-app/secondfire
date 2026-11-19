import { afterEach, describe, expect, it, vi } from "vitest";
import {
  KOALA_APPROVED_FINGERPRINT_MODELS,
  KOALA_FAKE_FINGERPRINT_MODEL,
  KOALA_FINGERPRINT_PURPOSE,
  koalaFakeFingerprintModel,
  koalaFingerprints,
  koalaMeaningSearch,
  koalaMeaningSearchSetting,
} from "./koala-memory-meaning.js";
import { KoalaModelGateway, koalaUnclassifiedRule } from "./koala-model-gateway.js";

const endpoint = "http://127.0.0.1:9/v1";
const actor = { spaceId: "space-1", userId: "user-1" };
const saved = { models: process.env.RAKAZO_LOCAL_MODELS, url: process.env.RAKAZO_LOCAL_MODELS_URL };
function gateway() {
  const store = { begin: vi.fn(async () => {}), end: vi.fn(async () => {}) };
  return { store, gateway: new KoalaModelGateway(store, koalaUnclassifiedRule) };
}
afterEach(() => {
  process.env.RAKAZO_LOCAL_MODELS = saved.models;
  process.env.RAKAZO_LOCAL_MODELS_URL = saved.url;
  if (saved.models === undefined) delete process.env.RAKAZO_LOCAL_MODELS;
  if (saved.url === undefined) delete process.env.RAKAZO_LOCAL_MODELS_URL;
});

describe("search by meaning, prepared and off", () => {
  it("has no approved fingerprint component and stays off whatever the setting says", () => {
    expect(KOALA_APPROVED_FINGERPRINT_MODELS).toEqual([]);
    expect(koalaMeaningSearchSetting({})).toEqual({
      enabled: false,
      reason: "spenta: la ricerca usa solo le parole",
    });
    expect(koalaMeaningSearchSetting({ KOALA_MEMORY_MEANING_SEARCH: "on" })).toEqual({
      enabled: false,
      reason: "richiesta, ma nessun componente di impronte è approvato",
    });
  });

  it("accepts the fake fingerprint only for the measurement, and no other model at all", () => {
    const fake = koalaFakeFingerprintModel(endpoint);
    expect(koalaMeaningSearch(fake)).toBeNull();
    expect(koalaMeaningSearch(fake, { measurement: true })).toEqual({
      model: fake,
      use: "measurement",
    });
    const other = { ...fake, provider: "openai", model: "text-embedding-3-large" };
    expect(koalaMeaningSearch(other, { measurement: true })).toBeNull();
  });

  it("sends fingerprints through the gateway, which records the decision first", async () => {
    process.env.RAKAZO_LOCAL_MODELS = KOALA_FAKE_FINGERPRINT_MODEL;
    process.env.RAKAZO_LOCAL_MODELS_URL = endpoint;
    const { store, gateway: gate } = gateway();
    const search = koalaMeaningSearch(koalaFakeFingerprintModel(endpoint), { measurement: true })!;
    const fingerprint = vi.spyOn(search.model, "fingerprint");
    const { vectors, calls } = await koalaFingerprints(gate, actor, search, ["durata", "durate"]);
    expect(calls).toBe(1);
    expect(vectors).toHaveLength(2);
    expect(vectors[0]).toEqual(vectors[1]);
    expect(store.begin).toHaveBeenCalledWith(
      expect.objectContaining({
        requestedProvider: "local",
        usedModel: KOALA_FAKE_FINGERPRINT_MODEL,
        purpose: KOALA_FINGERPRINT_PURPOSE,
        destination: "locale",
        reason: null,
      }),
    );
    expect(store.begin.mock.invocationCallOrder[0]).toBeLessThan(
      fingerprint.mock.invocationCallOrder[0]!,
    );
    // The texts never reach the decision record.
    expect(JSON.stringify(store.begin.mock.calls)).not.toContain("durata");
  });

  it("is refused by the gateway when the fingerprint model is not declared", async () => {
    delete process.env.RAKAZO_LOCAL_MODELS;
    const { gateway: gate } = gateway();
    const search = koalaMeaningSearch(koalaFakeFingerprintModel(endpoint), { measurement: true })!;
    const fingerprint = vi.spyOn(search.model, "fingerprint");
    await expect(koalaFingerprints(gate, actor, search, ["durata"])).rejects.toThrow(
      /Koala Gateway/,
    );
    expect(fingerprint).not.toHaveBeenCalled();
  });
});
