export type ImportRevision = {
  body: string;
  person_id: string | null;
  created_at: string;
  title?: string;
  state?: "active" | "review" | "archived";
  resolution?: "approved" | "rejected" | "superseded";
};

export type ImportDocument = {
  import_key: string;
  scope_id: string;
  group_id?: string;
  space_id?: string;
  author_id: string | null;
  audience: "team" | "person";
  state: "active" | "review" | "archived";
  editable_by: "members" | "author";
  sensitivity: 1;
  sensitivity_ceiling: 1;
  path: string;
  title: string;
  labels: string[];
  metadata: Record<string, unknown>;
  parent_import_key?: string;
  revisions_before?: number;
  more_parts?: boolean;
  revisions: ImportRevision[];
};

/** Where a document comes from in Base, shown to the administrator when it needs review. */
export type ImportSource = {
  kind: "note" | "private_note" | "proposal" | "sheet" | "rule" | "exception";
  id: string;
  spaceId: string;
  title: string;
};

export type ImportItem = { document: ImportDocument; source: ImportSource };

/**
 * The limits of one `POST /v1/admin/import` in Arkbrain 1c. Arkbrain measures its own JSON of the
 * batch, which also names every optional field, so each document and revision carries a margin.
 */
export const importLimits = {
  documents: 100,
  revisions: 1000,
  bytes: 8 * 1024 * 1024,
  documentMargin: 1024,
  revisionMargin: 512,
};

function importSize(document: ImportDocument, limits = importLimits) {
  return (
    Buffer.byteLength(JSON.stringify(document)) +
    limits.documentMargin +
    document.revisions.length * limits.revisionMargin
  );
}

/** Parents must be published before the first part of their children. */
export function planImportBatches(items: ImportItem[], limits = importLimits) {
  if (limits.revisions < 1) throw new RangeError("An import must allow at least one revision");
  const ordered = [
    ...items.filter(({ document }) => !document.parent_import_key),
    ...items.filter(({ document }) => document.parent_import_key),
  ];
  const batches: ImportItem[][] = [];
  const oversized: ImportItem[] = [];
  let current: ImportItem[] = [];
  let revisions = 0;
  let bytes = 0;
  function flush() {
    if (current.length) batches.push(current);
    current = [];
    revisions = 0;
    bytes = 0;
  }

  for (const item of ordered) {
    const { document } = item;
    const size = importSize(document, limits);
    const count = document.revisions.length;
    if (count > limits.revisions || size > limits.bytes) {
      const overhead = importSize(
        {
          ...document,
          revisions_before: count,
          more_parts: false,
          revisions: [],
        },
        limits,
      );
      const sizes = document.revisions.map(
        (revision) => Buffer.byteLength(JSON.stringify(revision)) + limits.revisionMargin + 1,
      );
      if (!count || sizes.some((size) => overhead + size > limits.bytes)) {
        oversized.push(item);
        continue;
      }
      flush();
      let start = 0;
      while (start < count) {
        let end = start;
        let partBytes = overhead;
        while (
          end < count &&
          end - start < limits.revisions &&
          partBytes + sizes[end]! <= limits.bytes
        ) {
          partBytes += sizes[end]!;
          end++;
        }
        batches.push([
          {
            ...item,
            document: {
              ...document,
              revisions_before: start,
              more_parts: end < count,
              revisions: document.revisions.slice(start, end),
            },
          },
        ]);
        start = end;
      }
      continue;
    }
    if (
      current.length === limits.documents ||
      revisions + count > limits.revisions ||
      bytes + size > limits.bytes
    )
      flush();
    current.push(item);
    revisions += count;
    bytes += size;
  }
  flush();
  return { batches, oversized };
}
