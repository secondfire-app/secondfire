type Policy = { tablename: string; policyname: string; qual: string | null; with_check: string | null };
// Nessuna eccezione: tutte le regole pubbliche devono verificare identità o appartenenza.
const exceptions: Readonly<Record<string, string>> = {};
function unsafe(expression: string) {
  const sql = expression.replace(/'([^']|'')*'/g, "''");
  const bare = sql.replace(/[()\s]/g, '').toLowerCase();
  return /\bor\s*\(*\s*(?:true\b|1\s*=\s*1\b)/i.test(sql) || bare === 'auth.uidisnotnull' ||
    !/(?:private\.(?:is_member|company_role|can_manage_agents|can_read_document|can_edit_document|can_read_document_file|can_upload_document_file|is_conversation_member|can_read_message|is_my_conversation|can_read_my_message|can_read_execution)\s*\(|auth\.uid\s*\()/i.test(sql);
}
export function unguardedPolicies(policies: readonly Policy[]) {
  return policies.filter(policy => !exceptions[`${policy.tablename}.${policy.policyname}`] &&
    [policy.qual, policy.with_check].some(expression => expression !== null && unsafe(expression)));
}
