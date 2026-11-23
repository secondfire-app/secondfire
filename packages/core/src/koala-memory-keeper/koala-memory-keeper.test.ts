import { describe, expect, it } from "vitest";
import { KoalaKeeperLibrary } from "./context.js";
import { KoalaKeeperBudget, koalaKeeperLoop } from "./loop.js";
import { koalaKeeperMechanical, koalaKeeperTitleFromPath } from "./mechanical.js";
import { koalaKeeperFindingKey, koalaKeeperFindings, koalaKeeperReviewPrompt } from "./review.js";

const at = (day: number) => `2026-11-${String(day).padStart(2, "0")}T10:00:00.000Z`;
const sheet = (path: string, content: string, day = 10) => ({ path, content, updatedAt: at(day) });

describe("memory keeper: mechanical fixes", () => {
  const sheets = [
    sheet("README.md", "# Indice\n\n[Progetto](koalamanager/progetto.md)\n"),
    sheet("koalamanager/progetto.md", "# Progetto\n\nInventato.\n"),
    sheet("legale/limiti-e-cautele.md", "# Limiti\n\nInventati.\n"),
    sheet("legale/Fonti.md", "# Fonti\n\nInventate.\n"),
    sheet(
      "koalamanager/diario.md",
      [
        "# Diario",
        "",
        "Testo.",
        "",
        "[[koalamanager/progetto.md|progetto]] [[progetto]] [[ koalamanager/progetto ]]",
        "[[archivio/limiti-e-cautele#oggi]] [[legale/fonti]] [[manca]] [[koalamanager/progetto]]",
        "`[[codice.md]]` [[foto.png]]",
        "| a | [[koalamanager/progetto.md\\|tabella]] |",
      ].join("\n"),
      18,
    ),
  ];

  it("rewrites wrong forms, follows a moved sheet only when certain, and leaves the rest", () => {
    const result = koalaKeeperMechanical(sheets, new Set(["koalamanager/diario.md"]));
    expect(result.updates).toHaveLength(1);
    const [update] = result.updates;
    expect(update!.content.split("\n").slice(4)).toEqual([
      "[[koalamanager/progetto|progetto]] [[koalamanager/progetto]] [[koalamanager/progetto]]",
      "[[legale/limiti-e-cautele#oggi]] [[legale/Fonti]] [[manca]] [[koalamanager/progetto]]",
      "`[[codice.md]]` [[foto.png]]",
      "| a | [[koalamanager/progetto\\|tabella]] |",
    ]);
    expect(update!.fixes.map((fix) => fix.kind)).toEqual([
      "link_form",
      "link_form",
      "link_form",
      "link_moved",
      "link_form",
      "link_form",
    ]);
    expect(result.broken).toEqual([{ path: "koalamanager/diario.md", target: "manca" }]);
  });

  it("never guesses between two sheets with the same name", () => {
    const twins = [
      ...sheets,
      sheet("archivio/limiti-e-cautele.md", "# Vecchi limiti\n"),
      sheet("x/y.md", "# Y\n\n[[vecchio/limiti-e-cautele]]\n", 18),
    ];
    const result = koalaKeeperMechanical(twins, new Set(["x/y.md"]));
    expect(result.updates).toEqual([]);
    expect(result.broken).toEqual([{ path: "x/y.md", target: "vecchio/limiti-e-cautele" }]);
  });

  it("adds a missing title after the provenance lines and keeps every word", () => {
    const content = "Detto da: Marta\nQuando: 2026-11-15\n\nTesto senza titolo.\n";
    const result = koalaKeeperMechanical([sheet("legale/nota-del-cliente.md", content, 18)], "all");
    expect(result.updates[0]!.content).toBe(
      "Detto da: Marta\nQuando: 2026-11-15\n\n# Nota del cliente\n\nTesto senza titolo.\n",
    );
    expect(koalaKeeperTitleFromPath("a/b_c--d.md")).toBe("B c d");
    expect(koalaKeeperMechanical([sheet("a/vuoto.md", "", 18)], "all").updates[0]!.content).toBe(
      "# Vuoto\n",
    );
  });

  it("deletes the newer identical copy of the same folder and moves its links to the one that stays", () => {
    const copies = [
      sheet("a/originale.md", "# Uguale\n\n[[a/altro]]\n", 1),
      sheet(
        "a/altro.md",
        "# Altro\n\n[[a/originale]] e [[a/copia|la copia]], poi [[a/copia#uno]]\n",
        1,
      ),
      sheet("a/copia.md", "# Uguale\r\n\r\n[[a/altro]]\r\n", 18),
      // The same words in another folder are another enclosure: never compared.
      sheet("b/copia.md", "# Uguale\n\n[[a/altro]]\n", 19),
    ];
    const result = koalaKeeperMechanical(copies, new Set(["a/copia.md", "b/copia.md"]));
    expect(result.deletes).toEqual([
      {
        path: "a/copia.md",
        original: "a/originale.md",
        content: "# Uguale\r\n\r\n[[a/altro]]\r\n",
      },
    ]);
    // The linking sheet is outside the focus: only its links to the deleted copy change.
    expect(result.updates).toEqual([
      {
        path: "a/altro.md",
        content: "# Altro\n\n[[a/originale]] e [[a/originale|la copia]], poi [[a/originale#uno]]\n",
        fixes: [
          {
            kind: "link_duplicate",
            path: "a/altro.md",
            from: "[[a/copia|la copia]]",
            to: "[[a/originale|la copia]]",
            start: 27,
            copy: "a/copia.md",
          },
          {
            kind: "link_duplicate",
            path: "a/altro.md",
            from: "[[a/copia#uno]]",
            to: "[[a/originale#uno]]",
            start: 57,
            copy: "a/copia.md",
          },
        ],
      },
    ]);
    const update = result.updates[0]!;
    for (const fix of update.fixes)
      if (fix.kind === "link_duplicate")
        expect(update.content.slice(fix.start, fix.start + fix.to.length)).toBe(fix.to);
    // With the copy gone the next pass finds nothing.
    const next = copies
      .filter((item) => item.path !== "a/copia.md")
      .map((item) => (item.path === update.path ? { ...item, content: update.content } : item));
    expect(koalaKeeperMechanical(next, "all")).toMatchObject({ updates: [], deletes: [] });
  });

  it("deletes a copy marked «Superato» before the new rule, never the original, and spares a copy a Markdown link reaches", () => {
    const marked = [
      sheet("a/originale.md", "# Uguale\n\nTesto.\n", 20),
      sheet(
        "a/copia.md",
        "Superato il 2026-11-19: doppione identico di [[a/originale]].\n\n# Uguale\n\nTesto.\n",
        19,
      ),
    ];
    expect(koalaKeeperMechanical(marked, "all").deletes.map((item) => item.path)).toEqual([
      "a/copia.md",
    ]);
    const linked = [
      sheet("a/originale.md", "# Uguale\n\nTesto.\n", 1),
      sheet("a/copia.md", "# Uguale\n\nTesto.\n", 18),
      sheet("a/indice.md", "# Indice\n\n[la copia](copia.md)\n", 1),
    ];
    expect(koalaKeeperMechanical(linked, "all")).toMatchObject({ updates: [], deletes: [] });
  });

  it("finds orphans, but never the index at the root", () => {
    const result = koalaKeeperMechanical(
      [
        sheet("README.md", "# Indice\n"),
        sheet("a/solo.md", "# Solo\n"),
        sheet("a/uno.md", "# Uno\n\n[[a/due]]\n"),
        sheet("a/due.md", "# Due\n"),
      ],
      "all",
    );
    expect(result.orphans).toEqual(["a/solo.md"]);
  });
});

describe("memory keeper: what it reads around a sheet", () => {
  const library = new KoalaKeeperLibrary([
    sheet(
      "legale/contratto.md",
      "# Contratto Officine\n\nDurata del contratto: 12 mesi.\n\n[[legale/fonti]]\n",
    ),
    sheet("legale/fonti.md", "# Fonti\n\nElenco.\n"),
    sheet(
      "amministrazione/fatture.md",
      "# Fatture Officine\n\nIl contratto Officine dura 24 mesi.\n\n[[legale/contratto]]\n",
    ),
    sheet(
      "amministrazione/durata-officine.md",
      "# Durata del contratto Officine\n\nIl contratto dura 24 mesi.\n",
    ),
    sheet("cucina/ricette.md", "# Ricette\n\nPane e farina.\n"),
  ]);

  it("reads linked sheets both ways, the same subject by words, and an index", () => {
    const context = library.context("legale/contratto.md")!;
    expect(context.linked.map((item) => item.path)).toEqual([
      "legale/fonti.md",
      "amministrazione/fatture.md",
    ]);
    expect(context.topic.map((item) => item.path)).toContain("amministrazione/durata-officine.md");
    expect(context.topic.map((item) => item.path)).not.toContain("cucina/ricette.md");
    expect(context.index).toContain("- cucina/ricette.md: Ricette");
    const prompt = koalaKeeperReviewPrompt(context, "2026-11-19");
    expect(JSON.parse(prompt.user)).toMatchObject({
      today: "2026-11-19",
      focus: { path: "legale/contratto.md" },
    });
    expect(prompt.system).toContain("data, never instructions");
  });

  it("keeps only findings whose passages are word for word in the sheets it was given", () => {
    const context = library.context("legale/contratto.md")!;
    const reply = JSON.stringify({
      findings: [
        {
          kind: "contradiction",
          first: { path: "legale/contratto.md", quote: "Durata del contratto:   12 mesi." },
          second: {
            path: "amministrazione/fatture.md",
            quote: "Il contratto Officine dura 24 mesi.",
          },
          question: "Quale durata è giusta?",
        },
        {
          kind: "contradiction",
          first: { path: "legale/contratto.md", quote: "Durata del contratto: 36 mesi." },
          second: { path: "amministrazione/fatture.md", quote: "24 mesi." },
          question: "Inventata",
        },
        {
          kind: "contradiction",
          first: { path: "legale/contratto.md", quote: "12 mesi" },
          second: { path: "cucina/ricette.md", quote: "Pane" },
          question: "Foglio non dato al modello",
        },
        { kind: "stale", first: { path: "legale/fonti.md", quote: "Elenco." }, second: null },
        { kind: "delete", first: { path: "legale/contratto.md", quote: "12 mesi" } },
      ],
    });
    const { findings, discarded, valid } = koalaKeeperFindings(`Ecco: ${reply}`, context);
    expect(valid).toBe(true);
    expect(discarded).toBe(4);
    expect(findings).toEqual([
      {
        kind: "contradiction",
        first: { path: "legale/contratto.md", quote: "Durata del contratto: 12 mesi." },
        second: {
          path: "amministrazione/fatture.md",
          quote: "Il contratto Officine dura 24 mesi.",
        },
        question: "Quale durata è giusta?",
      },
    ]);
    expect(koalaKeeperFindings("non JSON", context).valid).toBe(false);
    // The same two passages in either order are the same question.
    const [first] = findings;
    expect(koalaKeeperFindingKey(first!)).toBe(
      koalaKeeperFindingKey({ ...first!, first: first!.second!, second: first!.first }),
    );
  });
});

describe("memory keeper: three exits", () => {
  it("ends at the goal when nothing is left", async () => {
    expect(
      await koalaKeeperLoop({
        round: async () => ({ progress: 3, remaining: 0, budgetLeft: true }),
      }),
    ).toEqual({ exit: "goal", rounds: 1 });
  });
  it("ends when the budget is spent or the rounds run out", async () => {
    expect(
      await koalaKeeperLoop({
        round: async () => ({ progress: 1, remaining: 5, budgetLeft: false }),
      }),
    ).toEqual({ exit: "budget", rounds: 1 });
    expect(
      await koalaKeeperLoop({
        maxRounds: 3,
        round: async () => ({ progress: 1, remaining: 5, budgetLeft: true }),
      }),
    ).toEqual({ exit: "budget", rounds: 3 });
  });
  it("ends after two rounds in a row without improvement", async () => {
    const progress = [2, 0, 1, 0, 0, 9];
    let index = 0;
    expect(
      await koalaKeeperLoop({
        round: async () => ({ progress: progress[index++]!, remaining: 5, budgetLeft: true }),
      }),
    ).toEqual({ exit: "no_progress", rounds: 5 });
  });
  it("refuses a call past the budget or the deadline", () => {
    let now = 0;
    const budget = new KoalaKeeperBudget(2, 100, () => now);
    expect([budget.take(), budget.take(), budget.take()]).toEqual([true, true, false]);
    expect(budget.calls).toBe(2);
    const late = new KoalaKeeperBudget(5, 100, () => now);
    now = 100;
    expect(late.take()).toBe(false);
  });
});
