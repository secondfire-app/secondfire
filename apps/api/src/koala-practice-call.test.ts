import { ORPCError } from "@orpc/server";
import { KoalaPracticeError } from "@rakazo/db";
import { describe, expect, it } from "vitest";
import { koalaPracticeCall } from "./routes/koala-practices.js";

/**
 * Koala fork, sicurezza fra spazi (21/11/2026): a project that is missing and one the person may
 * not reach answer the same, «non trovato». Only who sees a project and may not manage it reads
 * «Non permesso». Integrazione del 21/11: the database refusing a write (row security, a check, a
 * trigger) says nothing more than a missing row, so it is «non trovato» too.
 */
describe("koalaPracticeCall", () => {
  const answer = async (error: unknown) => {
    try {
      await koalaPracticeCall(async () => {
        throw error;
      });
    } catch (caught) {
      return caught;
    }
    return undefined;
  };

  it("answers a write the database refused like a project that does not exist", async () => {
    const refused = await answer(new KoalaPracticeError("FORBIDDEN", "Non permesso", true));
    expect(refused).toBeInstanceOf(ORPCError);
    expect(refused).toMatchObject({ code: "NOT_FOUND", message: "Progetto non trovato" });
    const missing = await answer(new KoalaPracticeError("NOT_FOUND", "Pratica non trovata"));
    expect(missing).toMatchObject({ code: "NOT_FOUND", message: "Progetto non trovato" });
  });

  it("says «Non permesso» only to who sees the project and may not manage it", async () => {
    expect(await answer(new KoalaPracticeError("FORBIDDEN", "Non permesso"))).toMatchObject({
      code: "FORBIDDEN",
      message: "Non permesso",
    });
  });

  it("keeps a wrong value a wrong value, and lets other errors through", async () => {
    expect(
      await answer(new KoalaPracticeError("BAD_REQUEST", "Scadenza non valida")),
    ).toMatchObject({ code: "BAD_REQUEST", message: "Scadenza non valida" });
    const other = new Error("altro");
    expect(await answer(other)).toBe(other);
  });
});
