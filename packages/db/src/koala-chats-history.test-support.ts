import type { Pool } from "pg";
import { createDb } from "./database/client.js";
import { createKoalaChatsTestDatabase } from "./koala-chats.test-support.js";
import { asSystem } from "./database/row-security.js";

/**
 * The retrieval SQL suite keeps its large corpus in temporary tables. SECURITY DEFINER
 * authorization intentionally reads public tables, so mirror only the fixture's identities
 * and conversation metadata there. No policy or authorization function is replaced.
 */
export async function createKoalaHistoryQueryFixture() {
  const database = await createKoalaChatsTestDatabase();
  const db = createDb(database.runtimeUrl);
  const system = asSystem(db.prisma);
  const known = new Set<string>();
  const once = async (key: string, create: () => Promise<unknown>) => {
    if (known.has(key)) return;
    await create();
    known.add(key);
  };
  return {
    runtimeUrl: database.runtimeUrl,
    async authorize(pool: Pool, person: { userId?: string; spaceId: string }) {
      const threads = (
        await pool.query<{
          id: string;
          spaceId: string;
          userId: string;
          botId: string | null;
          groupId: string | null;
        }>("SELECT * FROM pg_temp.threads")
      ).rows;
      const bots = (
        await pool.query<{
          id: string;
          spaceId: string;
          userId: string;
          archivedAt: Date | null;
          name: string;
        }>("SELECT * FROM pg_temp.bots")
      ).rows;
      const groups = (
        await pool.query<{
          id: string;
          spaceId: string;
          userId: string;
          archivedAt: Date | null;
          name: string;
        }>("SELECT * FROM pg_temp.chat_groups")
      ).rows;
      for (const spaceId of new Set([...threads, ...bots, ...groups].map((row) => row.spaceId))) {
        await once(`space:${spaceId}`, async () => {
          await system.organization.create({
            data: { id: spaceId, name: spaceId, slug: spaceId, createdAt: new Date() },
          });
          await system.space.create({
            data: { id: spaceId, organizationId: spaceId, name: spaceId },
          });
        });
      }
      for (const userId of new Set([...threads, ...bots, ...groups].map((row) => row.userId)))
        await once(`user:${userId}`, () =>
          system.user.create({
            data: { id: userId, name: userId, email: `${userId}@example.test` },
          }),
        );
      await once("fixture-membership", async () => {
        const data = {
          organizationId: "synthetic-space",
          userId: "synthetic-user",
          role: "owner",
          createdAt: new Date(),
        };
        await system.member.create({ data: { ...data, id: "fixture-member" } });
        await system.spaceMember.create({
          data: { ...data, id: "fixture-member", spaceId: "synthetic-space" },
        });
      });
      for (const bot of bots) {
        await once(`bot:${bot.id}`, () =>
          system.bot.create({ data: { ...bot, name: bot.name ?? bot.id, color: "blue" } }),
        );
        await system.bot.update({ where: { id: bot.id }, data: { archivedAt: bot.archivedAt } });
      }
      for (const group of groups) {
        await once(`group:${group.id}`, () =>
          system.chatGroup.create({ data: { ...group, name: group.name ?? group.id } }),
        );
        await system.chatGroup.update({
          where: { id: group.id },
          data: { archivedAt: group.archivedAt },
        });
      }
      const members = (
        await pool.query<{ groupId: string; botId: string }>(
          "SELECT * FROM pg_temp.chat_group_members",
        )
      ).rows;
      await system.chatGroupMember.createMany({ data: members, skipDuplicates: true });
      for (const thread of threads)
        await once(`thread:${thread.id}`, async () => {
          const primary = thread.botId
            ? await system.thread.findUnique({ where: { primaryBotId: thread.botId } })
            : null;
          await system.thread.create({ data: { ...thread, isPrimary: !primary } });
          // The corpus also has a second synthetic thread for the same bot. Give that
          // thread an explicit share; current-thread SQL still excludes it from a search.
          if (primary && thread.botId) {
            await system.$executeRaw`INSERT INTO koala_chats ("threadId","spaceId","botId","ownerUserId","ownerName",kind)
            VALUES (${thread.id},${thread.spaceId},${thread.botId},${thread.userId},${thread.userId},'personal')`;
            await system.$executeRaw`INSERT INTO koala_chats_shares (id,"spaceId","threadId",recipient)
            VALUES (${thread.id},${thread.spaceId},${thread.id},'everyone')`;
          }
        });
      await pool.query(
        "SELECT set_config('app.space_id',$1,false),set_config('app.user_id',$2,false)",
        [person.spaceId, person.userId ?? ""],
      );
    },
    async cleanup() {
      await db.prisma.$disconnect();
      await db.pool.end();
      await database.cleanup();
    },
  };
}
