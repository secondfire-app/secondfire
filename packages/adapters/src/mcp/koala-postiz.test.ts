import { describe, expect, it, vi } from "vitest";
import { assertKoalaPostizPublish, verifyKoalaPostizAccount } from "./koala-postiz.js";

const target = { externalWorkspaceId: "spazio-prova", externalProfileId: "instagram-vendite" };
describe("Postiz, un solo profilo sociale nella delega", () => {
  it("verifica lo spazio e il profilo tramite il fornitore prima di accettare il collegamento", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ organization: { id: "spazio-prova" } }))
      .mockResolvedValueOnce(
        Response.json([{ id: "linkedin-direzione" }, { id: "instagram-vendite" }]),
      );
    await verifyKoalaPostizAccount(target, "inventato", fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const wrong = vi
      .fn()
      .mockResolvedValue(Response.json({ organization: { id: "altra-azienda" } }));
    await expect(verifyKoalaPostizAccount(target, "inventato", wrong)).rejects.toThrow(
      "spazio Postiz",
    );
    expect(wrong).toHaveBeenCalledTimes(1);
  });
  it("esclude un profilo mancante o disattivato anche nello spazio giusto", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ organization: { id: "spazio-prova" } }))
      .mockResolvedValueOnce(Response.json([{ id: "instagram-vendite", disabled: true }]));
    await expect(verifyKoalaPostizAccount(target, "inventato", fetcher)).rejects.toThrow("profilo");
  });
  it("permette Instagram Vendite e rifiuta l’intero invio se comprende anche LinkedIn Direzione", () => {
    const sales = { integrationId: "instagram-vendite", type: "now" };
    expect(() =>
      assertKoalaPostizPublish(target, "schedulePostTool", { socialPost: [sales] }),
    ).not.toThrow();
    for (const args of [
      { socialPost: [sales, { ...sales, integrationId: "linkedin-direzione" }] },
      { socialPost: [] },
      { socialPost: [{}] },
      { socialPost: [null] },
      {},
    ]) {
      expect(() => assertKoalaPostizPublish(target, "schedulePostTool", args)).toThrow("profilo");
    }
    expect(() => assertKoalaPostizPublish(target, "triggerTool", { socialPost: [sales] })).toThrow(
      "profilo",
    );
  });
});
