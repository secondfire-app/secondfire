import { expect, it } from 'vitest';
import { mergeEnvFile } from './env-file';
it('file nuovo: scrive solo le chiavi gestite', () => {
  expect(mergeEnvFile('', { A: '1', B: '2' })).toBe('A=1\nB=2\n');
});
it('aggiorna le chiavi gestite e conserva commenti, righe vuote e variabili aggiunte a mano', () => {
  const existing = '# locale\nA=vecchio\n\nEMBEDDING_BASE_URL=http://127.0.0.1:11434/v1\nexport B=prima\nA=doppione\n';
  expect(mergeEnvFile(existing, { A: 'nuovo', B: 'dopo', C: '3' })).toBe('# locale\nA=nuovo\n\nEMBEDDING_BASE_URL=http://127.0.0.1:11434/v1\nB=dopo\nC=3\n');
});
it('accetta file con fine riga Windows', () => {
  expect(mergeEnvFile('X=1\r\nA=0\r\n', { A: '9' })).toBe('X=1\nA=9\n');
});
