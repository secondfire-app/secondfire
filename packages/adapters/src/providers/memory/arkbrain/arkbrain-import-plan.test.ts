import { expect, it } from "vitest";
import type { ImportItem } from "./arkbrain-import-plan.js";
import { importLimits, planImportBatches } from "./arkbrain-import-plan.js";

const item = (
  key: string,
  revisions = 1,
  body = "Nota di prova.",
  parent?: string,
): ImportItem => ({
  document: {
    import_key: key,
    scope_id: "scope",
    author_id: null,
    audience: "team",
    state: "active",
    editable_by: "members",
    sensitivity: 1,
    sensitivity_ceiling: 1,
    path: `${key}.md`,
    title: key,
    labels: [],
    metadata: {},
    ...(parent && { parent_import_key: parent }),
    revisions: Array.from({ length: revisions }, () => ({
      body,
      person_id: null,
      created_at: "2026-11-01T00:00:00.000Z",
    })),
  },
  source: { kind: "note", id: key, spaceId: "office", title: `${key}.md` },
});
const keys = (batches: ImportItem[][]) =>
  batches.map((batch) => batch.map(({ document }) => document.import_key));

it("keeps every batch within the document, revision and size limits", () => {
  const many = Array.from({ length: 101 }, (_, n) => item(`n${n}`));
  expect(planImportBatches(many).batches.map((batch) => batch.length)).toEqual([100, 1]);

  const histories = [item("a", 600), item("b", 400), item("c", 1)];
  expect(keys(planImportBatches(histories).batches)).toEqual([["a", "b"], ["c"]]);

  const large = "x".repeat(5 * 1024 * 1024);
  expect(keys(planImportBatches([item("p", 1, large), item("q", 1, large)]).batches)).toEqual([
    ["p"],
    ["q"],
  ]);
});

it("returns a document larger than one batch instead of splitting its history", () => {
  const plan = planImportBatches([
    item("small"),
    item("long", importLimits.revisions + 1),
    item("huge", 1, "x".repeat(importLimits.bytes)),
  ]);
  expect(keys(plan.batches)).toEqual([["small"]]);
  expect(plan.oversized.map(({ document }) => document.import_key)).toEqual(["long", "huge"]);
});

it("sends an exception after the rule it belongs to", () => {
  const plan = planImportBatches([item("exception", 1, "Eccezione.", "rule"), item("rule")], {
    ...importLimits,
    documents: 1,
  });
  expect(keys(plan.batches)).toEqual([["rule"], ["exception"]]);
});
