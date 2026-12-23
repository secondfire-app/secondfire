import { describe, expect, it } from "vitest";
import { parsePhonePairingUrl } from "./phone-pairing.js";

const VALID_CODE = "a".repeat(43);

describe("secondfire phone-pairing schemes", () => {
  it("accepts Secondfire and legacy pairing links while keeping upstream links valid", () => {
    for (const scheme of ["rakazo", "secondfire", "koalateam", "koala-team"]) {
      expect(
        parsePhonePairingUrl(
          `${scheme}://pair?server=https%3A%2F%2Fmac-mini.tail1234.ts.net&code=${VALID_CODE}`,
        ),
      ).toEqual({
        ok: true,
        server: "https://mac-mini.tail1234.ts.net",
        code: VALID_CODE,
      });
    }
  });

  it("rejects unknown pairing link schemes", () => {
    expect(
      parsePhonePairingUrl(
        `other://pair?server=https%3A%2F%2Fmac-mini.tail1234.ts.net&code=${VALID_CODE}`,
      ),
    ).toEqual({ ok: false, reason: "invalid-url" });
  });
});
