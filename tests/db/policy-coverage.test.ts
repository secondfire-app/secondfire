import { expect, it } from 'vitest';
import { unguardedPolicies } from '../policy-coverage';
it.each(['1 = 1', 'company_id IS NOT NULL', "role = 'member'", 'false OR (2 > 1)', "'auth.uid()' IS NOT NULL"])('rifiuta una regola senza controllo identità: %s', expression => {
  for (const key of ['qual', 'with_check'] as const) {
    const policy = { tablename: 'probe', policyname: 'unguarded', qual: null, with_check: null, [key]: expression };
    expect(unguardedPolicies([policy])).toEqual([policy]);
  }
});
it('ammette solo controlli espliciti di appartenenza, ruolo o identità', () => {
  for (const expression of ['private.is_member(company_id)', 'private.company_role(company_id)', 'auth.uid() = user_id', 'private.is_my_conversation(company_id, id)', 'private.can_read_my_message(company_id, id)']) {
    expect(unguardedPolicies([{tablename: 'probe', policyname: 'guarded', qual: expression, with_check: null}])).toEqual([]);
  }
});
