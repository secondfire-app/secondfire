import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { webManifest } from "../../server/pwa-plugin";
import { BRAND_FULL_NAME, BRAND_NAME, withBrandName } from "./brand";

// This guard checks rendered catalog VALUES, not stable ids, package names or source comments.
// LICENSE and original copyright notices are the only permitted display-name exceptions;
// neither is an application catalog, email, manifest or HTML shell.
const catalogs = import.meta.glob("../../../../packages/i18n/locales/*/messages.po", {
  eager: true,
}) as Record<string, { messages: Record<string, unknown> }>;

describe("Koala display name", () => {
  it("rebrands every compiled web catalog without modifying its ids", () => {
    expect(Object.keys(catalogs).length).toBeGreaterThan(10);
    for (const [path, { messages }] of Object.entries(catalogs)) {
      const branded = withBrandName(messages);
      expect(Object.keys(branded), path).toEqual(Object.keys(messages));
      expect(JSON.stringify(Object.values(branded)), path).not.toContain("Rakazo");
    }
  });
  it("preserves interpolation values and leaves the original catalog intact", () => {
    const source = { Rakazo: ["Open Rakazo for ", ["name"]] };
    expect(withBrandName(source)).toEqual({ Rakazo: ["Open Koala for ", ["name"]] });
    expect(source.Rakazo[0]).toBe("Open Rakazo for ");
  });
  it("uses the full name for the application and its HTML title", () => {
    const manifest = webManifest();
    expect(manifest.name).toBe(BRAND_FULL_NAME);
    expect(manifest.short_name).toBe(BRAND_NAME);
    expect(JSON.stringify(manifest)).not.toContain("Rakazo");
    const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
    expect(html).toContain(`<title>${BRAND_FULL_NAME}</title>`);
    expect(html).not.toContain("Rakazo");
  });
});
