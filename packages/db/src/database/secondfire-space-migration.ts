// The deployment runner treats internal semicolons as separate statements.
// Only this migration is reviewed for replay after a lock timeout.
export function isAtomicSpaceMigration(name: string, sql: string) {
  return (
    name === "20270318000000_space_tables_row_security" &&
    /^(?:--[^\r\n]*\r?\n)*DO \$\$[^$]*\$\$;\s*$/i.test(sql) &&
    !/\b(COMMIT|ROLLBACK|CONCURRENTLY)\b/i.test(sql)
  );
}
