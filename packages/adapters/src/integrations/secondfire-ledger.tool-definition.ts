import type { ConnectorTool } from "@secondfire/adapter-kit";
import { z } from "zod";

export const ledgerOperation = z.enum(["due", "journal"]);
type LedgerOperation = z.infer<typeof ledgerOperation>;
const period = { from: z.iso.date(), to: z.iso.date() };
export const ledgerRow = z.strictObject({
  reference: z.string().regex(/^[A-Za-z0-9._/-]{1,64}$/),
  date: z.iso.date(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  amountMinor: z.int(),
});
const args = {
  due: z.strictObject(period),
  journal: z.strictObject({ ...period, expected: z.array(ledgerRow).max(100) }),
};

export function ledgerTool(
  operation: LedgerOperation,
  id: string,
  revision: string,
  catalogGroup: string,
): ConnectorTool {
  return {
    name: operation === "due" ? "ledger_read_due" : "ledger_read_journal_differences",
    label: operation === "due" ? "Read due dates" : "Compare journal entries",
    description:
      operation === "due"
        ? "Read due dates, references, currencies and signed amounts in minor units. Use at most 31 inclusive days and 100 rows."
        : "Compare journal entries against expected rows by unique line reference. Use signed amounts in minor units, at most 31 inclusive days and 100 rows. Only differences are returned.",
    inputSchema: z.toJSONSchema(args[operation], { io: "input" }),
    readOnly: true,
    route: {
      connectorId: "installed",
      resourceId: id,
      resourceRevision: revision,
      toolName: operation,
      catalogGroup,
    },
  };
}

type Row = z.infer<typeof ledgerRow>;
function indexRows(rows: Row[], from: string, to: string) {
  const indexed = new Map<string, Row>();
  for (const row of rows) {
    if (row.date < from || row.date > to || indexed.has(row.reference))
      throw new Error("Ambiguous ledger rows");
    indexed.set(row.reference, row);
  }
  return indexed;
}

export function ledgerQuery(operation: LedgerOperation, input: unknown) {
  const journal = operation === "journal" ? args.journal.parse(input) : undefined;
  const { from, to } = journal ?? args.due.parse(input);
  if (from > to || Date.parse(to) - Date.parse(from) > 30 * 86_400_000)
    throw new Error("Invalid ledger period");
  const expected = journal ? indexRows(journal.expected, from, to) : undefined;
  return {
    from,
    to,
    result(rows: Row[]) {
      const actual = indexRows(rows, from, to);
      if (!expected) return { rows };
      const differences = [];
      for (const reference of new Set([...actual.keys(), ...expected.keys()])) {
        const have = actual.get(reference);
        const want = expected.get(reference);
        if (
          have &&
          want &&
          have.date === want.date &&
          have.currency === want.currency &&
          have.amountMinor === want.amountMinor
        )
          continue;
        differences.push({ reference, actual: have ?? null, expected: want ?? null });
        if (differences.length > 100) throw new Error("Too many differences");
      }
      return { checked: rows.length, differences };
    },
  };
}
