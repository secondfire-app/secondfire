import { expect, it } from 'vitest';
import { agentSchema, agentPermissionSchema, draftSchema, canManageAgents, versionLabels } from './agents';
const id = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
it.each(['owner', 'admin', 'department_head', 'member'] as const)('permesso agenti distinto dal ruolo: %s', role => {
  expect(canManageAgents(role, false)).toBe(role === 'owner');
  expect(canManageAgents(role, true)).toBe(true);
});
it('nome e ruolo bastano e non mutano l’ingresso', () => {
  const input = {companyId: id, name: ' Paolo ', role: ' Commerciale '};
  expect(agentSchema.parse(input)).toEqual({companyId: id, name: 'Paolo', role: 'Commerciale', description: ''});
  expect(input.name).toBe(' Paolo ');
});
it.each([{name: ''}, {role: ' '}, {name: 'x'.repeat(101)}, {role: 'x'.repeat(161)}, {description: 'x'.repeat(1001)}, {companyId: 'altro'}])('scheda rifiuta dati non validi: %j', invalid => {
  expect(agentSchema.safeParse({companyId: id, name: 'Paolo', role: 'Commerciale', ...invalid}).success).toBe(false);
});
it('bozza conserva il testo e limita livello, nota e identificativi', () => {
  const input = {companyId: id, agentId: id, versionId: id, instructions: '  Istruzioni\n', modelLevel: 'standard', changeNote: ' Nota '};
  expect(draftSchema.parse(input)).toMatchObject({instructions: input.instructions, changeNote: 'Nota'});
  for (const invalid of [{modelLevel: 'premium'}, {instructions: 'x'.repeat(50001)}, {changeNote: 'x'.repeat(1001)}, {versionId: 'altro'}]) {
    expect(draftSchema.safeParse({...input, ...invalid}).success).toBe(false);
  }
});
it('permesso richiede booleano esplicito e gli stati hanno nomi italiani', () => {
  expect(agentPermissionSchema.safeParse({companyId: id, userId: id, enabled: true}).success).toBe(true);
  expect(agentPermissionSchema.safeParse({companyId: id, userId: id, enabled: 'true'}).success).toBe(false);
  expect(versionLabels).toEqual({draft: 'Bozza', published: 'Pubblicata', previous: 'Precedente'});
});
