import { test as base } from '@playwright/test';
import { sql } from '../helpers';
// Playwright riusa il worker fra file: la connessione si chiude una sola volta,
// dopo tutte le suite, non nell'afterAll di un singolo file.
export const test = base.extend<object, { databaseConnection: void }>({
  databaseConnection: [async ({browserName}, use) => {
    if (browserName !== 'chromium') throw new Error('Questa prova richiede Chrome locale.');
    await use();
    await sql.end();
  }, {scope: 'worker', auto: true}],
});
