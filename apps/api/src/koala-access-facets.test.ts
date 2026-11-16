import type { Actor } from "@rakazo/contracts";
import { KOALA_HIDDEN_ACCESS } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { expect, it } from "vitest";
import { koalaAccessFacetGuard } from "./koala-access-facets.js";
import { handleRpcError } from "./rpc-errors.js";

it("keeps a missing routine indistinguishable from a hidden one even on a bypass connection", async () => {
  const actor = { userId: "reader", spaceId: "company" } as Actor;
  const db = {
    routine: {
      findFirst: async ({ where }: { where: { id: string } }) =>
        where.id === "hidden" ? { botId: "hidden-bot" } : null,
    },
    $queryRaw: async () => [{ access: KOALA_HIDDEN_ACCESS }],
  } as unknown as PrismaClient;
  for (const routineId of ["hidden", "missing"]) {
    let failure: unknown;
    try {
      await koalaAccessFacetGuard(db, actor, ["routines", "update"], { routineId });
    } catch (error) {
      failure = error;
      try {
        handleRpcError(error, ["routines", "update"]);
      } catch (mapped) {
        failure = mapped;
      }
    }
    expect(failure).toMatchObject({
      code: "NOT_FOUND",
      status: 404,
      message: "Resource not found",
    });
  }
});
