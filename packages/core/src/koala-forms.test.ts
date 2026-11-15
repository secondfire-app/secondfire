import { KOALA_EARS, KOALA_NOSES } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { koalaLogoParts } from "./koala-forms.js";
import { KOALA_LOGO_PARTS } from "./koala-logo.js";

describe("approved Koala parts", () => {
  it("keeps the classic portrait identical point for point", () => {
    expect(koalaLogoParts({ ears: "classiche", nose: "classico" })).toEqual(KOALA_LOGO_PARTS);
  });
  it("replaces whole ears and nose without changing head, eyes or draw order", () => {
    const drawings = new Set<string>();
    for (const ears of KOALA_EARS) {
      for (const nose of KOALA_NOSES) {
        const parts = koalaLogoParts({ ears, nose });
        expect(parts.map((part) => part.name)).toEqual(KOALA_LOGO_PARTS.map((part) => part.name));
        for (const name of ["testa", "occhio-sinistro", "occhio-destro"])
          expect(parts.find((part) => part.name === name)).toBe(
            KOALA_LOGO_PARTS.find((part) => part.name === name),
          );
        expect(parts.find((part) => part.name === "naso")?.polygons).toHaveLength(1);
        drawings.add(JSON.stringify(parts));
      }
    }
    expect(drawings.size).toBe(40);
  });
});
