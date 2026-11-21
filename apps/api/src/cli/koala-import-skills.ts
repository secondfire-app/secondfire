// Koala fork, competenze grafiche (21/11/2026). Operator-only: install skill folders (SKILL.md and
// its text files) for one member of a space, on their request.
//   koala-import-skills.js [--dry-run] <space-id> <member-email> <folder>...
// The skills belong to that person and are available only in that space. A folder whose skill
// already exists there replaces its text and files; an identical one is left alone.
import { contentKeyProviderFromEnv, unwrapEnvFromKeyManager } from "@rakazo/adapters";
import { createDb } from "@rakazo/db";
import type { SkillFolder } from "../bots/koala-skill-folder.js";
import { readSkillFolder } from "../bots/koala-skill-folder.js";
import { importKoalaSkills } from "../bots/koala-skill-import.js";
import { loadEnv } from "../env.js";

const USAGE = "Usage: koala-import-skills.js [--dry-run] <space-id> <member-email> <folder>...\n";

const args = process.argv.slice(2);
const dryRun = args[0] === "--dry-run";
const [spaceId, email, ...folders] = dryRun ? args.slice(1) : args;
if (!spaceId?.trim() || !email?.includes("@") || !folders.length || folders.some((f) => !f)) {
  process.stderr.write(USAGE);
  process.exit(2);
}

let skills: SkillFolder[];
try {
  skills = await Promise.all(folders.map((folder) => readSkillFolder(folder)));
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}

await unwrapEnvFromKeyManager();
const env = loadEnv();
const { prisma, pool } = createDb(env.databaseUrl, { keyProvider: contentKeyProviderFromEnv() });
try {
  const results = await importKoalaSkills(prisma, {
    spaceId: spaceId.trim(),
    ownerEmail: email,
    skills,
    dryRun,
  });
  for (const [index, result] of results.entries()) {
    const skipped = skills[index]!.skipped;
    process.stdout.write(
      `${dryRun ? "would be " : ""}${result.change}: ${result.name} (${result.files} files${
        result.skillId ? `, ${result.skillId}` : ""
      })${skipped.length ? `; hidden entries left out: ${skipped.join(", ")}` : ""}\n`,
    );
  }
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
  await pool.end();
}
