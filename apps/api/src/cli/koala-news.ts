// Koala fork, bacheca «Novità» (21/11/2026). Operator-only: write the news board every person and
// every agent of this installation reads.
//   koala-news.js publish [--dry-run] < entry.json   one entry or a list (key, title, summary,
//                                                    text, howTo, images, publishedAt)
//   koala-news.js list
//   koala-news.js remove <key>
import { contentKeyProviderFromEnv, unwrapEnvFromKeyManager } from "@rakazo/adapters";
import { createDb } from "@rakazo/db";
import { loadEnv } from "../env.js";
import { KOALA_NEWS_USAGE, runKoalaNewsCommand } from "../koala-news-operator.js";

const args = process.argv.slice(2);
if (!["publish", "list", "remove"].includes(args[0] ?? "")) {
  process.stderr.write(KOALA_NEWS_USAGE);
  process.exit(2);
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

await unwrapEnvFromKeyManager();
const env = loadEnv();
const { prisma, pool } = createDb(env.databaseUrl, { keyProvider: contentKeyProviderFromEnv() });
try {
  const result = await runKoalaNewsCommand(prisma, args, readStdin);
  for (const line of result.out) process.stdout.write(`${line}\n`);
  for (const line of result.err) process.stderr.write(`${line}\n`);
  process.exitCode = result.code;
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
  await pool.end();
}
