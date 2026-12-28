import type { loadMessageAuthor, loadMessageAuthors, PrismaClient } from "@secondfire/db";
import { pilotWorkspaceInsider } from "@secondfire/secondfire/data-levels";

type Prisma = Pick<PrismaClient, "$queryRaw">;

/** The author's name, unless they are a guest of the Space: a guest's name never leaves it. */
export async function insiderName(
  prisma: Prisma,
  spaceId: string,
  author: Awaited<ReturnType<typeof loadMessageAuthor>>,
): Promise<string | undefined> {
  if (!author?.name) return undefined;
  return (await pilotWorkspaceInsider(prisma, { userId: author.id, spaceId }))
    ? author.name
    : undefined;
}

/** Leaves only the Space's own members among the authors that memory may name. */
export async function dropGuestNames(
  prisma: Prisma,
  spaceId: string,
  authors: Awaited<ReturnType<typeof loadMessageAuthors>>,
): Promise<void> {
  for (const [id, author] of authors)
    if (!(await insiderName(prisma, spaceId, author))) authors.delete(id);
}
