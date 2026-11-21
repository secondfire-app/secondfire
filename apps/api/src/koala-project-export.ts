import type { ArtifactStore } from "@rakazo/adapter-kit";
import { createAdapterContext } from "@rakazo/adapter-kit";
import type { Actor } from "@rakazo/contracts";
import type { KoalaProject, KoalaProjectFile, PrismaClient } from "@rakazo/db";
import {
  getKoalaProject,
  KoalaPracticeError,
  koalaSourceFile,
  listKoalaProjectFiles,
  runAsTenant,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { strToU8, zipSync } from "fflate";
import type { Hono } from "hono";

/**
 * Koala fork, progetti (21/11/2026): «Esporta» puts a project in a zip: a summary, its chats as
 * text and its files. Only what the person may read: the same barriers as in the app.
 */
export const KOALA_PROJECT_EXPORT_MAX_BYTES = 200 * 1024 * 1024;

type Deps = { prisma: PrismaClient; artifacts: Pick<ArtifactStore, "get"> };
type Block = { type?: string; text?: string; name?: string; fileName?: string };

const STAGES = { todo: "Da fare", in_progress: "In corso", done: "Fatto" } as const;

export function koalaExportSlug(value: string) {
  return (
    value
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "progetto"
  );
}

function summary(project: KoalaProject, files: KoalaProjectFile[], skipped: string[]) {
  const lines = [
    `# ${project.title}`,
    "",
    project.clientName ? `- Cliente: ${project.clientName}` : "- Cliente: nessuno",
    `- Stato: ${STAGES[project.stage]}`,
    `- Scadenza: ${project.dueDate ?? "nessuna"}`,
    `- Cartella di memoria: ${project.memoryFolder}/`,
    `- Creato il: ${project.createdAt.toISOString().slice(0, 10)}`,
    "",
    "## Chi ci lavora",
    ...project.agents.map((agent) => `- ${agent.name}${agent.kind === "team" ? " (team)" : ""}`),
    ...project.members.map((member) => `- ${member.name}`),
    "",
    "## Chat",
    ...project.chats.map((chat) => `- ${chat.title || "Chat"}`),
    "",
    "## File",
    ...files.map((file) => `- ${file.name}${file.by ? ` (${file.by})` : ""}`),
  ];
  if (skipped.length) lines.push("", "## Non inclusi", ...skipped.map((name) => `- ${name}`));
  return `${lines.join("\n")}\n`;
}

function blockText(blocks: unknown) {
  if (!Array.isArray(blocks)) return "";
  return (blocks as Block[])
    .map((block) =>
      block.type === "text" && block.text
        ? block.text
        : block.name || block.fileName
          ? `[allegato: ${block.name ?? block.fileName}]`
          : "",
    )
    .filter(Boolean)
    .join("\n");
}

async function transcript(prisma: PrismaClient, threadId: string, title: string) {
  const messages = await prisma.message.findMany({
    where: { threadId },
    orderBy: { seq: "asc" },
    select: { role: true, blocks: true, botId: true, authorUserId: true, createdAt: true },
  });
  const botIds = [...new Set(messages.flatMap((message) => message.botId ?? []))];
  const userIds = [...new Set(messages.flatMap((message) => message.authorUserId ?? []))];
  const [bots, users] = await Promise.all([
    prisma.bot.findMany({ where: { id: { in: botIds } }, select: { id: true, name: true } }),
    prisma.user
      .findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } })
      .catch(() => []),
  ]);
  const names = new Map([...bots, ...users].map((row) => [row.id, row.name]));
  const body = messages
    .map((message) => {
      const who =
        (message.botId && names.get(message.botId)) ||
        (message.authorUserId && names.get(message.authorUserId)) ||
        (message.role === "user" ? "Persona" : "Agente");
      const text = blockText(message.blocks);
      return text ? `**${who}**, ${message.createdAt.toISOString()}\n\n${text}\n` : "";
    })
    .filter(Boolean);
  return `# ${title}\n\n${body.join("\n")}`;
}

async function fileBytes(deps: Deps, actor: Actor, file: KoalaProjectFile) {
  const scope = { spaceId: actor.spaceId, userId: actor.userId };
  const storageKey =
    file.kind === "source" && file.versionId
      ? (await koalaSourceFile(deps.prisma, scope, file.versionId))?.storageKey
      : (
          await deps.prisma.artifact.findFirst({
            where: { id: file.id, spaceId: actor.spaceId },
            select: { storageKey: true },
          })
        )?.storageKey;
  if (!storageKey) return null;
  return deps.artifacts.get(
    storageKey,
    createAdapterContext(scope, "project", `koala-project-export:${file.id}`),
  );
}

const unique = (taken: Set<string>, path: string) => {
  const dot = path.lastIndexOf(".");
  const [stem, ext] =
    dot > path.lastIndexOf("/") ? [path.slice(0, dot), path.slice(dot)] : [path, ""];
  let candidate = path;
  for (let n = 2; taken.has(candidate); n += 1) candidate = `${stem}-${n}${ext}`;
  taken.add(candidate);
  return candidate;
};

/** The zip of a project, as the person sees it. */
export function koalaProjectArchive(deps: Deps, actor: Actor, practiceId: string) {
  const scope = { spaceId: actor.spaceId, userId: actor.userId };
  return runAsTenant(scope, async () => {
    const project = await getKoalaProject(deps.prisma, scope, practiceId);
    const files = await listKoalaProjectFiles(deps.prisma, scope, practiceId);
    const entries: Record<string, Uint8Array> = {};
    const taken = new Set<string>();
    for (const [index, chat] of project.chats.entries()) {
      const title = chat.title || "Chat";
      const path = unique(
        taken,
        `chat/${String(index + 1).padStart(2, "0")}-${koalaExportSlug(title)}.md`,
      );
      entries[path] = strToU8(await transcript(deps.prisma, chat.threadId, title));
    }
    const skipped: string[] = [];
    let total = 0;
    for (const file of files) {
      try {
        const bytes = await fileBytes(deps, actor, file);
        if (!bytes) {
          skipped.push(file.name);
          continue;
        }
        if (total + bytes.byteLength > KOALA_PROJECT_EXPORT_MAX_BYTES) {
          skipped.push(`${file.name} (archivio troppo grande)`);
          continue;
        }
        total += bytes.byteLength;
        entries[unique(taken, `file/${file.name.replace(/[\\/\0]/g, "_")}`)] = bytes;
      } catch (error) {
        getLogger().warn("koala.project.export_file_unreadable", {
          "artifact.id": file.id,
          error: error instanceof Error ? error.message : String(error),
        });
        skipped.push(file.name);
      }
    }
    entries["progetto.md"] = strToU8(summary(project, files, skipped));
    const date = new Date().toISOString().slice(0, 10);
    return {
      fileName: `progetto-${koalaExportSlug(project.title)}-${date}.zip`,
      bytes: zipSync(entries, { level: 6 }),
    };
  });
}

/** `GET /api/koala/projects/:id/export`, with the app's session and space header. */
export function mountKoalaProjectExportRoute(
  app: Hono,
  deps: Deps & { sessionActor: (request: Request) => Promise<Actor | null> },
): void {
  app.get("/api/koala/projects/:id/export", async (c) => {
    const headers = { "cache-control": "no-store" };
    const actor = await deps.sessionActor(c.req.raw);
    if (!actor) return c.text("Unauthorized", 401, headers);
    try {
      const archive = await koalaProjectArchive(deps, actor, c.req.param("id"));
      return new Response(archive.bytes, {
        headers: {
          ...headers,
          "content-type": "application/zip",
          "content-disposition": `attachment; filename="${archive.fileName}"`,
        },
      });
    } catch (error) {
      if (error instanceof KoalaPracticeError) return c.text("Progetto non trovato", 404, headers);
      throw error;
    }
  });
}
