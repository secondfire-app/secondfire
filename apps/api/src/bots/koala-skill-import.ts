// Koala fork, competenze grafiche (21/11/2026): an operator installs skill folders for one person
// in one space, on that person's request. The skills are the person's own, available only in that
// space (as an account import writes them), with their text files beside SKILL.md. The procedure
// history records each change as made by the system, and a security event names the operator.
import { BUILTIN_AGENT_SKILLS } from "@rakazo/adapters";
import { findSkillByName } from "@rakazo/core";
import type { Prisma, PrismaClient } from "@rakazo/db";
import { AVAILABILITY_SELECT, runAsSystem } from "@rakazo/db";
import { assertNameFreeWhereAvailable } from "../spaces/name-claims.js";
import type { SkillFolder } from "./koala-skill-folder.js";

export type SkillImportChange = "created" | "updated" | "unchanged";

export type SkillImportResult = {
  name: string;
  skillId: string | null;
  change: SkillImportChange;
  files: number;
};

export class SkillImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SkillImportError";
  }
}

type Tx = Prisma.TransactionClient;
type Owner = { userId: string; spaceId: string };

async function resolveOwner(tx: Tx, spaceId: string, email: string): Promise<Owner> {
  const users = await tx.user.findMany({
    where: { email: { equals: email.trim(), mode: "insensitive" } },
    select: { id: true, deactivatedAt: true },
    take: 2,
  });
  if (users.length !== 1) throw new SkillImportError("No single account has that email");
  const user = users[0]!;
  if (user.deactivatedAt) throw new SkillImportError("That account is deactivated");
  const member = await tx.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId, userId: user.id } },
    select: { userId: true },
  });
  if (!member) throw new SkillImportError("That account is not a member of the space");
  return { userId: user.id, spaceId };
}

function sameFiles(stored: unknown, files: Record<string, string>): boolean {
  if (!stored || typeof stored !== "object" || Array.isArray(stored))
    return Object.keys(files).length === 0;
  const entries = Object.entries(stored as Record<string, unknown>);
  return (
    entries.length === Object.keys(files).length &&
    entries.every(([path, text]) => files[path] === text)
  );
}

async function existingSkill(tx: Tx, owner: Owner, name: string) {
  const rows = await tx.agentSkill.findMany({
    where: {
      userId: owner.userId,
      OR: [
        { spaceId: owner.spaceId },
        { allSpaces: true },
        { availableIn: { some: { spaceId: owner.spaceId } } },
      ],
    },
    include: { availableIn: AVAILABILITY_SELECT },
  });
  const row = findSkillByName(rows, name);
  if (!row) return null;
  // Only a skill of this space alone is replaced: changing a shared one would reach other spaces.
  if (
    row.source !== "user" ||
    row.spaceId !== owner.spaceId ||
    row.allSpaces ||
    row.availableIn.some((entry) => entry.spaceId !== owner.spaceId)
  )
    throw new SkillImportError(
      `A skill named "${row.name}" is already available here from elsewhere; change it in the app`,
    );
  return row;
}

async function importOne(
  tx: Tx,
  owner: Owner,
  skill: SkillFolder,
  dryRun: boolean,
): Promise<SkillImportResult> {
  const files = Object.keys(skill.files).length;
  if (BUILTIN_AGENT_SKILLS.some((b) => b.name.toLowerCase() === skill.name.toLowerCase()))
    throw new SkillImportError(`"${skill.name}" is the name of a built-in skill`);
  const row = await existingSkill(tx, owner, skill.name);
  if (row) {
    if (
      row.name === skill.name &&
      row.description === skill.description &&
      row.content === skill.content &&
      sameFiles(row.files, skill.files)
    )
      return { name: skill.name, skillId: row.id, change: "unchanged", files };
    if (!dryRun)
      await tx.agentSkill.update({
        where: { id: row.id },
        data: {
          name: skill.name,
          description: skill.description,
          content: skill.content,
          files: skill.files,
        },
      });
    return { name: skill.name, skillId: row.id, change: "updated", files };
  }
  await assertNameFreeWhereAvailable(tx, "skill", owner, skill.name, {
    allSpaces: false,
    spaceIds: [owner.spaceId],
  });
  if (dryRun) return { name: skill.name, skillId: null, change: "created", files };
  const created = await tx.agentSkill.create({
    data: {
      spaceId: owner.spaceId,
      userId: owner.userId,
      name: skill.name,
      description: skill.description,
      content: skill.content,
      files: skill.files,
      source: "user",
      allSpaces: false,
    },
    select: { id: true },
  });
  return { name: skill.name, skillId: created.id, change: "created", files };
}

export async function importKoalaSkills(
  prisma: PrismaClient,
  input: { spaceId: string; ownerEmail: string; skills: SkillFolder[]; dryRun?: boolean },
): Promise<SkillImportResult[]> {
  const names = input.skills.map((skill) => skill.name.toLowerCase());
  if (new Set(names).size !== names.length)
    throw new SkillImportError("Two folders have the same skill name");
  const dryRun = input.dryRun ?? false;
  return runAsSystem("operator installs skill folders for a space member", () =>
    prisma.$transaction(async (tx) => {
      const owner = await resolveOwner(tx, input.spaceId, input.ownerEmail);
      const results: SkillImportResult[] = [];
      for (const skill of input.skills) results.push(await importOne(tx, owner, skill, dryRun));
      const changed = results.filter((result) => result.change !== "unchanged");
      if (!dryRun && changed.length)
        await tx.securityEvent.create({
          data: {
            type: "agent_skill.imported",
            userId: owner.userId,
            spaceId: owner.spaceId,
            metadata: {
              by: "operator",
              skills: changed.map(({ name, skillId, change, files }) => ({
                name,
                skillId,
                change,
                files,
              })),
            },
          },
        });
      return results;
    }),
  );
}
