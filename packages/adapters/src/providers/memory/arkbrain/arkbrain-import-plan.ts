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

export function importSize(document: ImportDocument, limits = importLimits) {
  return (
    Buffer.byteLength(JSON.stringify(document)) +
    limits.documentMargin +
    document.revisions.length * limits.revisionMargin
  );
}

/**
 * Splits documents into batches within the limits. Parents precede their children, so a child
 * finds its parent in the same or an earlier batch. A document that alone exceeds a batch is
 * returned in `oversized`: delivery 1d splits one document's history across batches
 * (`revisions_before`, `more_parts`); until then the caller stops and shows it.
 */
export function planImportBatches(items: ImportItem[], limits = importLimits) {
  const ordered = [
    ...items.filter(({ document }) => !document.parent_import_key),
    ...items.filter(({ document }) => document.parent_import_key),
  ];
  const batches: ImportItem[][] = [];
  const oversized: ImportItem[] = [];
  let current: ImportItem[] = [];
  let revisions = 0;
  let bytes = 0;
  for (const item of ordered) {
    const size = importSize(item.document, limits);
    const count = item.document.revisions.length;
    if (count > limits.revisions || size > limits.bytes) {
      oversized.push(item);
      continue;
    }
    if (
      current.length === limits.documents ||
      revisions + count > limits.revisions ||
      bytes + size > limits.bytes
    ) {
      batches.push(current);
      current = [];
      revisions = 0;
      bytes = 0;
    }
    current.push(item);
    revisions += count;
    bytes += size;
  }
  if (current.length) batches.push(current);
  return { batches, oversized };
}
