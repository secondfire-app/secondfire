import type { Hono } from "hono";
import { expect, it } from "vitest";

export function testWorkFileUploads(setup: () => Promise<{ app: Hono }>) {
  const xml = new TextEncoder().encode('<?xml version="1.0"?><ordine>caffè &amp; tè</ordine>');
  it("refuses a conflicting suffix even with the canonical XML type", async () => {
    const { app } = await setup();
    const response = await app.request("/api/artifacts?botId=bot-1&mimeType=application/xml", {
      method: "POST",
      headers: { "content-type": "application/octet-stream", "x-rakazo-file-name": "ordine.docm" },
      body: xml,
    });
    expect(response.status).toBe(400);
  });

  it.each([
    ["ordine.XML", "text/xml; charset=UTF-8", "application/xml", xml],
    ["ordine.xml", "application/octet-stream", "application/xml", xml],
    [
      "ordine.xml.p7m",
      "application/x-pkcs7-mime",
      "application/pkcs7-mime",
      Uint8Array.of(48, 0, 255),
    ],
  ] as const)("round-trips %s with reported type %s", async (name, reported, type, bytes) => {
    const { app } = await setup();
    const url = "/api/artifacts";
    const upload = await app.request(
      `${url}?botId=bot-1&mimeType=${encodeURIComponent(reported)}`,
      {
        method: "POST",
        headers: { "content-type": "application/octet-stream", "x-rakazo-file-name": name },
        body: bytes,
      },
    );
    expect(upload.status).toBe(200);
    expect(await upload.json()).toMatchObject({ name, mimeType: type, size: bytes.length });
    const download = await app.request(`${url}/art-1?botId=bot-1`);
    expect(download.headers.get("content-type")).toBe(type);
    expect(download.headers.get("content-disposition")).toBe("attachment");
    expect(download.headers.get("x-content-type-options")).toBe("nosniff");
    expect(download.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    expect(new Uint8Array(await download.arrayBuffer())).toEqual(bytes);
  });
}
