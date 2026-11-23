import { koalaFingerprintPassage, koalaFingerprintQuestion } from "@rakazo/core";
import { describe, expect, it, vi } from "vitest";
import {
  KOALA_FINGERPRINT_COHERENCE_MIN,
  KoalaFingerprintPrefixError,
  koalaFingerprintCoherence,
  koalaFingerprintServiceFromEnv,
  koalaFingerprintServiceModel,
  koalaIsLocalAddress,
  koalaMemoryFingerprints,
} from "./koala-fingerprint-service.js";
import { KOALA_FINGERPRINT_PURPOSE } from "./koala-memory-meaning.js";
import { KoalaModelGateway, koalaAdmitAllRule } from "./koala-model-gateway.js";

const actor = { spaceId: "space-1", userId: "user-1" };
const MODEL = "intfloat/multilingual-e5-base";

function service(reply: (inputs: string[]) => number[][] = (inputs) => inputs.map(() => [1, 0])) {
  const sent: Array<{ url: string; inputs: string[] }> = [];
  const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { inputs: string[]; truncate: boolean };
    expect(body.truncate).toBe(true);
    sent.push({ url: String(url), inputs: body.inputs });
    return new Response(JSON.stringify(reply(body.inputs)), { status: 200 });
  }) as unknown as typeof fetch;
  return { sent, fetcher };
}
function gateway() {
  const store = { begin: vi.fn(async () => {}), end: vi.fn(async () => {}) };
  return { store, gateway: new KoalaModelGateway(store, koalaAdmitAllRule) };
}

describe("the installation's fingerprint service", () => {
  it("fails when a text reaches the model without «query: » or «passage: »", async () => {
    const { sent, fetcher } = service();
    const model = koalaFingerprintServiceModel("http://impronte:80", MODEL, fetcher);
    await expect(model.fingerprint(["un testo senza prefisso"])).rejects.toBeInstanceOf(
      KoalaFingerprintPrefixError,
    );
    await expect(
      model.fingerprint([koalaFingerprintPassage("buono"), "senza prefisso"]),
    ).rejects.toBeInstanceOf(KoalaFingerprintPrefixError);
    // Nothing left the process.
    expect(sent).toEqual([]);
    await model.fingerprint([koalaFingerprintQuestion("quanto costa?")]);
    expect(sent).toEqual([{ url: "http://impronte:80/embed", inputs: ["query: quanto costa?"] }]);
  });

  it("puts the prefixes itself, through Koala Gateway, under «impronte della memoria»", async () => {
    const { sent, fetcher } = service();
    const { store, gateway: gate } = gateway();
    const fingerprints = koalaMemoryFingerprints(gate, {
      model: koalaFingerprintServiceModel("http://impronte:80/", MODEL, fetcher),
      name: `local/${MODEL}`,
    })!;
    await fingerprints.ofQuestion(actor, "Sappiamo quanto ci costano le materie prime?");
    await fingerprints.ofPassages(actor, ["ottone 7,10", "acciaio 4,20"]);
    expect(sent.map((call) => call.inputs)).toEqual([
      ["query: Sappiamo quanto ci costano le materie prime?"],
      ["passage: ottone 7,10", "passage: acciaio 4,20"],
    ]);
    expect(store.begin).toHaveBeenCalledTimes(2);
    expect(store.begin).toHaveBeenCalledWith(
      expect.objectContaining({
        purpose: KOALA_FINGERPRINT_PURPOSE,
        requestedProvider: "local",
        usedModel: MODEL,
        // The installation's own machine: nothing goes out.
        destination: "locale",
        reason: null,
        userId: "user-1",
        spaceId: "space-1",
      }),
    );
    // The texts never reach the register of the decisions.
    expect(JSON.stringify(store.begin.mock.calls)).not.toContain("ottone");
  });

  it("is refused by the Gateway for a model the owner has not approved", async () => {
    const { sent, fetcher } = service();
    const { gateway: gate } = gateway();
    const other = koalaFingerprintServiceModel("http://impronte:80", "altro/modello", fetcher);
    // Not approved: no search by meaning can be made with it at all.
    expect(koalaMemoryFingerprints(gate, { model: other, name: "local/altro/modello" })).toBeNull();
    // And a call that names the service's operation with it is refused before it leaves.
    await expect(
      gate.call(
        {
          ...actor,
          provider: "local",
          model: "altro/modello",
          method: "api-key",
          purpose: KOALA_FINGERPRINT_PURPOSE,
          operation: "fingerprint",
          operatorFingerprintEndpoint: true,
        },
        () => other.fingerprint([koalaFingerprintPassage("x")]),
      ),
    ).rejects.toThrow(/modello di impronte non approvato/);
    await expect(
      gate.call(
        {
          ...actor,
          provider: "local",
          model: MODEL,
          method: "api-key",
          purpose: KOALA_FINGERPRINT_PURPOSE,
          operation: "fingerprint",
        },
        async () => [],
      ),
    ).rejects.toThrow(/servizio di impronte non configurato/);
    expect(sent).toEqual([]);
  });

  it("accepts only a local address: the service has no way out", () => {
    for (const url of [
      "http://impronte:80",
      "http://127.0.0.1:8080",
      "http://localhost:8080",
      "http://10.213.72.5",
      "http://192.168.1.4:80",
      "http://172.20.0.3",
    ])
      expect(koalaIsLocalAddress(url), url).toBe(true);
    for (const url of [
      "https://api.example.com",
      "http://8.8.8.8",
      "http://172.32.0.1",
      "http://utente:segreto@impronte:80",
      "ftp://impronte",
      "impronte",
    ])
      expect(koalaIsLocalAddress(url), url).toBe(false);
    expect(() => koalaFingerprintServiceModel("https://api.example.com", MODEL)).toThrow(/local/);
  });

  it("is read from the settings: off when unset, refused for an unapproved model", () => {
    expect(koalaFingerprintServiceFromEnv({})).toBeNull();
    expect(koalaFingerprintServiceFromEnv({ KOALA_FINGERPRINT_URL: "  " })).toBeNull();
    const read = koalaFingerprintServiceFromEnv({ KOALA_FINGERPRINT_URL: "http://impronte:80" })!;
    expect(read.name).toBe(`local/${MODEL}`);
    expect(read.model).toMatchObject({ provider: "local", model: MODEL, operator: true });
    expect(() =>
      koalaFingerprintServiceFromEnv({
        KOALA_FINGERPRINT_URL: "http://impronte:80",
        KOALA_FINGERPRINT_MODEL: "altro/modello",
      }),
    ).toThrow(/not approved/);
  });

  it("checks that a sentence alone and in a block gets the same fingerprint", async () => {
    const sound = service((inputs) => inputs.map((text) => [text.length, 1]));
    expect(
      await koalaFingerprintCoherence(
        koalaFingerprintServiceModel("http://impronte:80", MODEL, sound.fetcher),
      ),
    ).toBeGreaterThanOrEqual(KOALA_FINGERPRINT_COHERENCE_MIN);
    // The known defect: inside a block the fingerprint depends on the position.
    const broken = service((inputs) =>
      inputs.map((_text, index) => (index === 1 ? [0, 1] : [1, 0])),
    );
    expect(
      await koalaFingerprintCoherence(
        koalaFingerprintServiceModel("http://impronte:80", MODEL, broken.fetcher),
      ),
    ).toBeLessThan(KOALA_FINGERPRINT_COHERENCE_MIN);
  });
});
