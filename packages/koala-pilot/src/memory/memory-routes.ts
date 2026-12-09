import type { Context, Hono } from "hono";
import * as z from "zod";
import type { ChatActor, ChatDependencies } from "../chat/http.js";
import { chatPath, chatRequest, found, parseBody, pathId, textBody, uuid } from "../chat/http.js";
import { PilotPermissionError, requireManager } from "../data-levels.js";
import { pilotKoalaMemoryEnabled } from "../runtime.js";
import {
  appendRevision,
  assertMemoryMember,
  createEntry,
  currentEntries,
  editableEntry,
  entryBody,
  entryHistory,
  memoryTransaction,
  openEntries,
} from "./entries.js";
import { duplicateFingerprint } from "./search-service.js";
import { memorySettings, settingsBody, writeFromMessage, writerBody } from "./writer.js";

const expected = z.object({ revision: z.number().int().positive() });
const base = `${chatPath}/memory`;

export function mountPilotMemory(
  app: Hono,
  deps: ChatDependencies & {
    events: { publishSpaceChange?: (spaceId: string, kind: "memory") => Promise<void> };
  },
) {
  const { prisma } = deps;
  const rawMember = chatRequest(deps);
  const rawParticipant = chatRequest(deps, true);
  const member = (handler: (c: Context, actor: ChatActor) => Promise<Response>) =>
    rawMember(async (c, actor) => {
      if (!(await pilotKoalaMemoryEnabled(prisma, actor.spaceId))) found(undefined);
      return handler(c, actor);
    });
  const participant = (handler: (c: Context, actor: ChatActor) => Promise<Response>) =>
    rawParticipant(async (c, actor) => {
      if (!(await pilotKoalaMemoryEnabled(prisma, actor.spaceId))) found(undefined);
      return handler(c, actor);
    });

  const change = (handler: (c: Context, actor: ChatActor) => Promise<Response>) =>
    member(async (c, actor) => {
      const result = await handler(c, actor);
      await deps.events.publishSpaceChange?.(actor.spaceId, "memory");
      return result;
    });

  app.get(
    base,
    member(async (c, actor) => {
      await assertMemoryMember(prisma, actor);
      const [entries, settings, [role]] = await Promise.all([
        currentEntries(prisma),
        memorySettings(prisma, actor),
        prisma.$queryRaw<
          { manager: boolean }[]
        >`SELECT koala_pilot_manages(${actor.spaceId}) AS manager`,
      ]);
      return c.json({
        entries: await openEntries(prisma, actor, entries),
        settings,
        canManage: role?.manager === true,
      });
    }),
  );
  app.post(
    `${base}/ask`,
    participant(async (c, actor) => {
      const { query } = await parseBody(c, z.object({ query: textBody.max(500) }));
      const { askMemory } = await import("./memory-mcp.js");
      const sources = await askMemory(prisma, actor, query);
      return c.json({ sources });
    }),
  );
  app.post(
    `${base}/entries`,
    change(async (c, actor) => {
      await assertMemoryMember(prisma, actor);
      const input = await parseBody(
        c,
        entryBody.extend({
          kind: z.enum(["sheet", "rule"]),
          exceptionOf: uuid.optional(),
        }),
      );
      return memoryTransaction(prisma, actor, async (tx) => {
        if (input.exceptionOf) {
          const common = found((await currentEntries(tx, input.exceptionOf))[0]);
          if (
            input.kind !== "rule" ||
            common.kind !== "rule" ||
            common.exceptionOf ||
            common.state !== "active"
          )
            throw new PilotPermissionError("BAD_REQUEST", "Scegli una regola comune attiva.");
          if (common.canEdit)
            throw new PilotPermissionError(
              "BAD_REQUEST",
              "Puoi aggiornare direttamente la regola.",
            );
          if (
            (await currentEntries(tx)).some(
              (entry) => entry.exceptionOf === common.id && entry.state === "active",
            )
          )
            throw new PilotPermissionError("CONFLICT", "Hai già un’eccezione per questa regola.");
        }
        return c.json(await createEntry(prisma, tx, actor, input), 201);
      });
    }),
  );
  app.get(
    `${base}/entries/:entry/history`,
    member(async (c, actor) => {
      const entries = await entryHistory(prisma, pathId(c, "entry"));
      found(entries[0]);
      return c.json({ entries: await openEntries(prisma, actor, entries) });
    }),
  );
  app.put(
    `${base}/entries/:entry`,
    change(async (c, actor) => {
      const id = pathId(c, "entry");
      const input = await parseBody(c, entryBody.extend(expected.shape));
      return memoryTransaction(prisma, actor, async (tx) => {
        const current = await editableEntry(tx, id, input.revision);
        return c.json(await appendRevision(prisma, tx, actor, id, current.revision + 1, input));
      });
    }),
  );
  app.post(
    `${base}/entries/:entry/restore`,
    change(async (c, actor) => {
      const id = pathId(c, "entry");
      const input = await parseBody(c, expected.extend({ restore: expected.shape.revision }));
      return memoryTransaction(prisma, actor, async (tx) => {
        const current = await editableEntry(tx, id, input.revision);
        const [old] = await openEntries(prisma, actor, await entryHistory(tx, id, input.restore));
        return c.json(
          await appendRevision(prisma, tx, actor, id, current.revision + 1, found(old)),
        );
      });
    }),
  );
  app.post(
    `${base}/entries/:entry/archive`,
    change(async (c, actor) => {
      const id = pathId(c, "entry");
      const input = await parseBody(c, expected.extend({ review: z.boolean().default(false) }));
      return memoryTransaction(prisma, actor, async (tx) => {
        const current = await editableEntry(tx, id, input.revision);
        if (input.review && !(await memorySettings(tx, actor)).keeper)
          throw new PilotPermissionError("FORBIDDEN", "Il custode della memoria è spento.");
        const [entry] = await openEntries(prisma, actor, [current]);
        return c.json(
          await appendRevision(
            prisma,
            tx,
            actor,
            id,
            current.revision + 1,
            found(entry),
            input.review ? "review" : "archived",
          ),
        );
      });
    }),
  );
  app.put(
    `${base}/settings`,
    change(async (c, actor) => {
      await requireManager(prisma, actor);
      const input = await parseBody(c, settingsBody);
      await memoryTransaction(prisma, actor, async (tx) => {
        await tx.$executeRaw`
        INSERT INTO koala_pilot_memory_settings VALUES (${actor.spaceId}, ${input.writer}, ${input.keeper})
        ON CONFLICT (space_id) DO UPDATE SET writer = EXCLUDED.writer, keeper = EXCLUDED.keeper
      `;
      });
      return c.json(input);
    }),
  );
  app.post(
    `${base}/review`,
    change(async (c, actor) => {
      await requireManager(prisma, actor);
      return memoryTransaction(prisma, actor, async (tx) => {
        if (!(await memorySettings(tx, actor)).keeper)
          throw new PilotPermissionError("FORBIDDEN", "Il custode della memoria è spento.");
        const entries = await openEntries(
          prisma,
          actor,
          (await currentEntries(tx))
            .filter((entry) => entry.kind === "sheet" && entry.state === "active")
            .reverse(),
        );
        const seen = new Set<string>();
        let review = 0;
        for (const entry of entries) {
          const fingerprint = duplicateFingerprint(entry.body);
          if (seen.has(fingerprint)) {
            await appendRevision(prisma, tx, actor, entry.id, entry.revision + 1, entry, "review");
            review++;
          }
          seen.add(fingerprint);
        }
        return c.json({ review });
      });
    }),
  );
  app.post(
    `${base}/writer`,
    change(async (c, actor) => {
      await assertMemoryMember(prisma, actor);
      const input = await parseBody(c, writerBody);
      return c.json(await writeFromMessage(prisma, actor, input));
    }),
  );
}
