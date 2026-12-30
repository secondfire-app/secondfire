// The deployment runner treats internal semicolons as separate statements.
// Only these single blocks are reviewed for replay after a lock timeout.
export function isAtomicSpaceMigration(name: string, sql: string) {
  return (
    (name === "20270318000000_space_tables_row_security" ||
      name === "20270329000000_secondfire_home_send" ||
      name === "20270330000000_secondfire_record_progress") &&
    /^(?:--[^\r\n]*\r?\n)*DO \$\$[^$]*\$\$;\s*$/i.test(sql) &&
    !/\b(COMMIT|ROLLBACK|CONCURRENTLY)\b/i.test(sql)
  );
}
