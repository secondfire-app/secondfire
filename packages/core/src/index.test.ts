import { describe, expect, it } from 'vitest';
import { canManageCompany, canChangeRole, invitationSchema, departmentSchema, loginSchema, acceptanceSchema, assignmentSchema, roleChangeSchema, companyIdSchema, userMessage } from './index';
const companyId = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const userId = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';

describe('permessi aziendali', () => {
  it.each([['owner', true], ['admin', true], ['department_head', false], ['member', false]] as const)('%s gestisce: %s', (role, expected) => expect(canManageCompany(role)).toBe(expected));
  it.each([
    ['member', 'member', 'admin', 2, false], ['department_head', 'member', 'admin', 2, false],
    ['admin', 'owner', 'member', 2, false], ['owner', 'owner', 'member', 1, false],
    ['owner', 'owner', 'admin', 2, true], ['admin', 'member', 'department_head', 1, true],
    ['owner', 'owner', 'owner', 1, true], ['admin', 'member', 'owner', 1, true],
  ] as const)('%s cambia %s in %s con %i titolari: %s', (actor, target, next, owners, expected) => {
    expect(canChangeRole(actor, target, next, owners)).toBe(expected);
  });
});
describe('confini e normalizzazione', () => {
  it('normalizza invito senza alterare ingresso', () => {
    const input = { companyId, email: ' Persona@Example.test ', role: 'member' };
    expect(invitationSchema.parse(input).email).toBe('persona@example.test');
    expect(input.email).toBe(' Persona@Example.test ');
  });
  it.each(['', 'manca-chiocciola', 'a@'])('rifiuta email %s', email => expect(invitationSchema.safeParse({ companyId, email, role: 'member' }).success).toBe(false));
  it('rifiuta ruolo inventato e azienda non valida', () => {
    expect(invitationSchema.safeParse({ companyId, email: 'a@example.test', role: 'superuser' }).success).toBe(false);
    expect(companyIdSchema.safeParse('esterno').success).toBe(false);
    expect(roleChangeSchema.safeParse({ companyId, userId, role: 'admin' }).success).toBe(true);
  });
  it('reparto richiede nome non vuoto e breve', () => {
    expect(departmentSchema.parse({ companyId, name: ' Vendite ' }).name).toBe('Vendite');
    expect(departmentSchema.safeParse({ companyId, name: '  ' }).success).toBe(false);
    expect(departmentSchema.safeParse({ companyId, name: 'x'.repeat(101) }).success).toBe(false);
  });
  it('password nuova richiede 12 caratteri, accesso non cambia password', () => {
    expect(acceptanceSchema.safeParse({ invitationId: companyId, password: 'breve' }).success).toBe(false);
    expect(acceptanceSchema.safeParse({ invitationId: companyId, password: 'a'.repeat(12) }).success).toBe(true);
    expect(loginSchema.parse({ email: 'a@example.test', password: ' password ' }).password).toBe(' password ');
  });
  it('assegnazione richiede identificativi validi e booleano esplicito', () => {
    expect(assignmentSchema.safeParse({ companyId, departmentId: companyId, userId, isHead: true }).success).toBe(true);
    expect(assignmentSchema.safeParse({ companyId, departmentId: companyId, userId, isHead: 'false' }).success).toBe(false);
  });
  it.each([
    [{ code: '23505' }, 'Esiste già una voce con questi dati.'],
    [{ code: '23503' }, 'Il reparto contiene persone oppure il collegamento non è valido.'],
    [{ code: '42501' }, 'Non hai il permesso di eseguire questa operazione.'],
    [{ code: 'P0001' }, 'Operazione non consentita: verifica i titolari e i dati inseriti.'],
    [new Error('database password secret'), 'Operazione non riuscita. Riprova.'],
    [null, 'Operazione non riuscita. Riprova.'],
  ])('traduce errori senza dettagli tecnici', (error, message) => expect(userMessage(error)).toBe(message));
});
