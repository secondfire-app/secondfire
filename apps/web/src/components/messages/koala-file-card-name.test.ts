import { describe, expect, it } from "vitest";
import { splitFileName } from "./koala-file-card-name";

describe("splitFileName", () => {
  it("keeps the extension and the end of a long name visible", () => {
    const name = "relazione-trimestrale-ferramenta-lucciola-terzo-trimestre-2026.pdf";
    const { head, tail } = splitFileName(name);
    expect(tail).toBe("e-2026.pdf");
    expect(head + tail).toBe(name);
  });

  it("does not split a short name", () => {
    expect(splitFileName("note.pdf")).toEqual({ head: "note.pdf", tail: "" });
    expect(splitFileName("README")).toEqual({ head: "README", tail: "" });
  });

  it("treats a very long suffix as part of the name", () => {
    const name = "verbale.assemblea-straordinaria-dei-soci";
    expect(splitFileName(name)).toEqual({
      head: "verbale.assemblea-straordinaria-de",
      tail: "i-soci",
    });
  });

  it("never cuts inside an emoji or accented character", () => {
    const name = "preventivo-ristrutturazione-città-🏠🏠🏠.pdf";
    const { head, tail } = splitFileName(name);
    expect(head + tail).toBe(name);
    expect(tail).toBe("tà-🏠🏠🏠.pdf");
  });

  it("splits a dot file without an extension at its end", () => {
    expect(splitFileName(".env.example-molto-lungo")).toEqual({
      head: ".env.example-molto",
      tail: "-lungo",
    });
  });
});
