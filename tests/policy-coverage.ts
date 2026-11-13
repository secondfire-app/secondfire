type Policy = { tablename: string; policyname: string; qual: string | null; with_check: string | null };
// Nessuna eccezione: tutte le regole pubbliche devono verificare identità o appartenenza.
const exceptions: Readonly<Record<string, string>> = {};
export function unguardedPolicies(policies: readonly Policy[]) {
  return policies.filter(policy => !exceptions[`${policy.tablename}.${policy.policyname}`] &&
    [policy.qual, policy.with_check].some(expression => expression !== null && !/(?:private\.(?:is_member|company_role|can_manage_agents)\s*\(|auth\.uid\s*\()/i.test(expression.replace(/'([^']|'')*'/g, "''"))));
}
