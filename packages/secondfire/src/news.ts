import { open } from "node:fs/promises";
import type { AgentRunRequest } from "@secondfire/adapter-kit";
import { readSecondfireEnv } from "@secondfire/core";
import type { Hono } from "hono";
import * as z from "zod";
import type { ChatDependencies } from "./chat/http.js";
import { readNewsTool } from "./news.tool-definition.js";

const newsSchema = z
  .array(
    z
      .object({
        key: z.string().regex(/^[a-z0-9-]{1,80}$/),
        publishedAt: z.iso.datetime({ offset: true }),
        title: z.string().trim().min(1).max(120),
        summary: z.string().trim().min(1).max(300),
        text: z.string().trim().min(1).max(4000),
        howTo: z.string().trim().max(2000).optional(),
      })
      .strict(),
  )
  .max(100)
  .refine((entries) => new Set(entries.map(({ key }) => key)).size === entries.length);

export async function readPilotNews(file = readSecondfireEnv("NEWS_FILE"), now = Date.now()) {
  if (!file) return [];
  const handle = await open(file, "r");
  try {
    const stat = await handle.stat();
    const { size } = stat;
    if (!stat.isFile() || size > 512_000) throw new Error("Bacheca Novità non valida.");
    const buffer = Buffer.alloc(size + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead !== size) throw new Error("Bacheca Novità aggiornata durante la lettura.");
    return newsSchema
      .parse(JSON.parse(buffer.subarray(0, bytesRead).toString("utf8")))
      .filter(({ publishedAt }) => Date.parse(publishedAt) <= now)
      .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  } finally {
    await handle.close();
  }
}

export function mountPilotNews(app: Hono, { sessionUser }: ChatDependencies) {
  app.get("/api/secondfire/news", async (c) => {
    if (!(await sessionUser(c.req.raw))) return c.json({ error: "Accedi per continuare." }, 401);
    return c.json({ entries: await readPilotNews() });
  });
}

export function withNewsTool(request: AgentRunRequest): AgentRunRequest {
  const tools = request.tools.filter(({ name }) => name !== readNewsTool.name);
  if (!readSecondfireEnv("NEWS_FILE")) return { ...request, tools };
  return {
    ...request,
    tools: [...tools, readNewsTool],
    async executeTool(name, args, ...rest) {
      if (name !== readNewsTool.name) return request.executeTool?.(name, args, ...rest);
      try {
        return { entries: (await readPilotNews()).slice(0, 10) };
      } catch {
        return { error: "La bacheca Novità non è disponibile." };
      }
    },
  };
}
