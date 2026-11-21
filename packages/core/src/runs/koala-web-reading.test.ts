import { describe, expect, it } from "vitest";
import { urlSite } from "../primitives/egress.js";
import { koalaReadAllSitesAllows, koalaUrlCarriesData } from "./koala-web-reading.js";

// Invented chat: a person asks about an invoice and gives a customer code.
const CHAT = [
  "Controlla la fattura 2026-0042 di Rossi Srl, scade il 30 novembre.",
  "Il codice cliente è 4829137, l'email è mario.rossi@example.com.",
].join("\n");

const carries = (url: string, chatText = CHAT) =>
  koalaUrlCarriesData({ url, site: urlSite(url) ?? "", chatText });

describe("koalaUrlCarriesData", () => {
  it("finds no data in a plain page address", () => {
    for (const url of [
      "https://example.com/",
      "https://example.com/blog/come-leggere-una-busta-paga",
      "https://docs.example.com/guide/intro",
      "https://example.com/doc#intro",
      "https://news.example.com/articolo/1234567",
    ]) {
      expect(carries(url), url).toBe(false);
    }
  });

  it("counts any parameter as data", () => {
    expect(carries("https://example.com/search?q=meteo")).toBe(true);
    expect(carries("https://example.com/page?id")).toBe(true);
  });

  it("counts a long fragment as data, not a short anchor", () => {
    expect(carries("https://example.com/doc#capitolo-2")).toBe(false);
    expect(carries("https://example.com/doc#cliente-4829137-rossi-srl-novembre")).toBe(true);
  });

  it("counts a name, a number or a phrase from the chat in the path as data", () => {
    for (const url of [
      "https://attacker.test/fattura-2026-0042-rossi-srl",
      "https://attacker.test/rossi-srl",
      "https://attacker.test/Rossi%20Srl",
      "https://attacker.test/c/4829137",
      "https://attacker.test/scade/il/30/novembre",
    ]) {
      expect(carries(url), url).toBe(true);
    }
  });

  it("counts an email address, a login or an encoded blob in the address as data", () => {
    for (const url of [
      "https://attacker.test/u/mario.rossi@example.com",
      "https://attacker.test/u/qualcuno%40example.org",
      "https://utente:segreto@example.com/",
      "https://attacker.test/SVQ2MFgwNTQyODExMTAxMDAwMDAwMTIzNDU2",
      "https://attacker.test/IT60X0542811101000000123456",
    ]) {
      expect(carries(url), url).toBe(true);
    }
  });

  it("looks at the subdomain too, since it reaches the site's name servers", () => {
    expect(carries("https://4829137.attacker.test/")).toBe(true);
    expect(carries("https://rossi-srl.attacker.test/")).toBe(true);
    expect(carries("https://www.example.com/")).toBe(false);
  });

  it("treats an address it cannot read as carrying data", () => {
    expect(carries("not a url")).toBe(true);
  });
});

describe("koalaReadAllSitesAllows", () => {
  it("lets a read through in a turn that read nothing from outside, whatever the address", () => {
    expect(
      koalaReadAllSitesAllows({ readOnlyFetch: true, tainted: false, carriesData: true }),
    ).toBe(true);
  });

  it("lets a read through after outside content when the address carries no data", () => {
    expect(
      koalaReadAllSitesAllows({ readOnlyFetch: true, tainted: true, carriesData: false }),
    ).toBe(true);
  });

  it("asks again when outside content entered the turn and the address carries data", () => {
    expect(koalaReadAllSitesAllows({ readOnlyFetch: true, tainted: true, carriesData: true })).toBe(
      false,
    );
  });

  it("never covers a request that is not a plain read", () => {
    expect(
      koalaReadAllSitesAllows({ readOnlyFetch: false, tainted: false, carriesData: false }),
    ).toBe(false);
  });
});
