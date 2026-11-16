import { koalaChecksContract } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { CONSULTANT_RPC_PATHS, consultantRpcAllowed } from "./consultant-access.js";

describe("koala checks access", () => {
  it("keeps every koalaChecks call closed to consultant accounts", () => {
    const paths = Object.keys(koalaChecksContract).map((name) => ["koalaChecks", name]);
    expect(paths).toHaveLength(10);
    for (const path of paths) expect(consultantRpcAllowed(path)).toBe(false);
    expect([...CONSULTANT_RPC_PATHS].some((path) => path.startsWith("koalaChecks/"))).toBe(false);
  });
});
