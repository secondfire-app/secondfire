import type { PrismaClient } from "@secondfire/db";
import { restrictedMemoryThreadIds, runAsSystem } from "@secondfire/db";
import { getLogger } from "@secondfire/logging";
import { pilotEnabled } from "@secondfire/secondfire/runtime";
import type { WorkActivityRow } from "./work-activity.js";

export async function secondfireWorkActivityRows(
  prisma: PrismaClient,
  userId: string,
  rows: (WorkActivityRow & { threadId: string })[],
): Promise<WorkActivityRow[]> {
  const workingThreads = [
    ...new Set(rows.filter(({ status }) => status === "working").map(({ threadId }) => threadId)),
  ];
  if (!pilotEnabled() || !workingThreads.length) return rows.map(({ threadId, ...row }) => row);
  // Read the marker after loading the steps: a step can be written just after the thread is marked.
  const restricted = await runAsSystem("check live activity thread classification", () =>
    restrictedMemoryThreadIds(prisma, workingThreads),
  ).catch((error) => {
    getLogger().error("live activity thread classification", error);
    return new Set(workingThreads);
  });
  const generic = restricted.size ? await workActivityCopy(prisma, userId) : "";
  return rows.map(({ threadId, ...row }) =>
    row.status === "working" && restricted.has(threadId) ? { ...row, line: generic } : row,
  );
}

async function workActivityCopy(prisma: PrismaClient, userId: string) {
  const person = await runAsSystem("read locale for live activity", () =>
    prisma.user.findUnique({ where: { id: userId }, select: { locale: true } }),
  ).catch((error) => {
    getLogger().error("live activity locale lookup", error);
    return null;
  });
  if (person?.locale?.split("-")[0] !== "it") return "At work";
  const { default: catalog } = await import("@secondfire/i18n/secondfire-catalog", {
    with: { type: "json" },
  });
  return catalog.it.MGQJAy.translation;
}
