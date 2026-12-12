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

it("splits a long history and rejects a revision larger than one batch", () => {
  const plan = planImportBatches([
    item("small"),
    item("long", importLimits.revisions + 1),
    item("huge", 1, "x".repeat(importLimits.bytes)),
  ]);
  expect(keys(plan.batches)).toEqual([["small"], ["long"], ["long"]]);
  expect(plan.batches[1]?.[0]?.document).toMatchObject({ revisions_before: 0, more_parts: true });
  expect(plan.batches[1]?.[0]?.document.revisions).toHaveLength(1000);
  expect(plan.batches[2]?.[0]?.document).toMatchObject({
    revisions_before: 1000,
    more_parts: false,
  });
  expect(plan.batches[2]?.[0]?.document.revisions).toHaveLength(1);
  expect(plan.oversized.map(({ document }) => document.import_key)).toEqual(["huge"]);
});

it("sends an exception after the rule it belongs to", () => {
  const plan = planImportBatches([item("exception", 1, "Eccezione.", "rule"), item("rule")], {
    ...importLimits,
    documents: 1,
  });
  expect(keys(plan.batches)).toEqual([["rule"], ["exception"]]);
});

it("splits by bytes before publication and leaves the child after the last part", () => {
  const limits = { ...importLimits, bytes: 2800 };
  const plan = planImportBatches(
    [item("child", 1, "Note", "parent"), item("parent", 3, "é".repeat(200))],
    limits,
  );
  expect(keys(plan.batches)).toEqual([["parent"], ["parent"], ["parent"], ["child"]]);
  expect(plan.batches.flat().map(({ document }) => document.more_parts)).toEqual([
    true,
    true,
    false,
    undefined,
  ]);
  expect(plan.oversized).toEqual([]);
});
