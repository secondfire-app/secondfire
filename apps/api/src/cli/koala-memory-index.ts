// Koala fork, memoria: ricerca unica (23/11/2026). Operator-only: index what the memory already
// holds (chats, sheets, agents' notes, practices). The API does the same by itself, a pass a
// minute; this command does it at once and says the counts. It prints counts, never contents,
// and can be repeated: a place is written once.
//   koala-memory-index.js --anteprima [--spazio <id>]   what a run would write and remove; writes nothing
//   koala-memory-index.js --esegui [--spazio <id>]      runs until nothing is left to index
//   koala-memory-index.js --stato [--spazio <id>]       places, pieces and fingerprints per deposit
//   koala-memory-index.js --rifai --spazio <id>         forgets that space's index and builds it again
import { contentKeyProviderFromEnv, unwrapEnvFromKeyManager } from "@rakazo/adapters";
import { createDb } from "@rakazo/db";
import { loadEnv } from "../env.js";
import {
  KOALA_MEMORY_INDEX_USAGE,
  runKoalaMemoryIndexCommand,
} from "../koala-memory-index-operator.js";

const args = process.argv.slice(2);
if (!args.some((arg) => ["--anteprima", "--esegui", "--stato", "--rifai"].includes(arg))) {
  process.stderr.write(KOALA_MEMORY_INDEX_USAGE);
  process.exit(2);
}

await unwrapEnvFromKeyManager();
const env = loadEnv();
const { prisma, pool } = createDb(env.databaseUrl, { keyProvider: contentKeyProviderFromEnv() });
try {
  const result = await runKoalaMemoryIndexCommand(
    { prisma, memorySheets: env.memorySheets },
    args,
    (line) => process.stdout.write(`${line}\n`),
  );
  for (const line of result.err) process.stderr.write(`${line}\n`);
  process.exitCode = result.code;
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
  await pool.end();
}
