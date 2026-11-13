import {spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, beforeEach, expect, it} from 'vitest';
import {acquirePdfSlot} from './pdf-slots';
let root: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'koala-slots-test-')); });
afterEach(() => rmSync(root, {recursive: true, force: true}));
const deadPid = () => {
  const finished = spawnSync(process.execPath, ['-e', '']);
  if (!finished.pid) throw new Error('Processo di prova non avviato');
  return finished.pid;
};
function occupy(index: number, owner: unknown) {
  const slot = join(root, String(index));
  mkdirSync(slot);
  writeFileSync(join(slot, 'owner.json'), JSON.stringify(owner));
}
it('due posti al massimo, poi un messaggio chiaro; il rilascio libera il posto', () => {
  const first = acquirePdfSlot({root, maxAgeMs: 60_000});
  const second = acquirePdfSlot({root, maxAgeMs: 60_000});
  expect(() => acquirePdfSlot({root, maxAgeMs: 60_000})).toThrow('due PDF');
  first();
  const third = acquirePdfSlot({root, maxAgeMs: 60_000});
  expect(readdirSync(root).sort()).toEqual(['0', '1']);
  second(); third();
  expect(readdirSync(root)).toEqual([]);
});
it('recupera i posti lasciati da un processo terminato', () => {
  const pid = deadPid();
  for (const index of [0, 1]) occupy(index, {pid, startedAt: Date.now(), token: `morto-${index}`});
  const release = acquirePdfSlot({root, maxAgeMs: 60_000});
  expect(JSON.parse(readFileSync(join(root, '0', 'owner.json'), 'utf8'))).toMatchObject({pid: process.pid});
  release();
  expect(readdirSync(root)).toEqual(['1']);
});
it('rispetta un processo vivo e recente, recupera un posto oltre il tempo massimo', () => {
  for (const index of [0, 1]) occupy(index, {pid: process.pid, startedAt: Date.now(), token: `vivo-${index}`});
  expect(() => acquirePdfSlot({root, maxAgeMs: 60_000})).toThrow('due PDF');
  rmSync(join(root, '1'), {recursive: true});
  occupy(1, {pid: process.pid, startedAt: Date.now() - 120_000, token: 'vecchio'});
  const release = acquirePdfSlot({root, maxAgeMs: 60_000});
  release();
});
it('posti senza proprietario: recenti rispettati, vecchi recuperati', () => {
  for (const index of [0, 1]) mkdirSync(join(root, String(index)));
  expect(() => acquirePdfSlot({root, maxAgeMs: 60_000})).toThrow('due PDF');
  const old = new Date(Date.now() - 120_000);
  utimesSync(join(root, '0'), old, old);
  const release = acquirePdfSlot({root, maxAgeMs: 60_000});
  release();
});
it('un proprietario illeggibile vale come posto senza proprietario', () => {
  occupy(0, 'non è un proprietario');
  occupy(1, {pid: -1});
  expect(() => acquirePdfSlot({root, maxAgeMs: 60_000})).toThrow('due PDF');
});
