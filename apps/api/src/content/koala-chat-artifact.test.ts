import type { ArtifactStore } from "@rakazo/adapter-kit";
import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { IsolationError } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import { getChatArtifact } from "./artifacts.js";

/**
 * Koala fork, revisione della chat del Coordinatore (21/11/2026): the Designer, added to the
 * owner's chat with the Coordinator, attached the homepage and a ZIP. The app asks for a file of
 * the chat under the chat's agent (the Coordinator), and the server looked only for files of that
 * agent: the owner saw «Non vedo l'allegato». Invented data.
 */
const owner: Actor = {
  userId: "owner-1",
  spaceId: "space-1",
  email: "owner@example.test",
  isDeploymentOwner: false,
};

function row(botId: string, runId: string | null) {
  return {
    id: "artifact-1",
    botId,
    groupId: null,
    runId,
    storageKey: "store-1",
    name: "Anteprima della homepage",
    description: null,
    mimeType: "text/html",
    size: 5,
    version: 1,
    createdAt: new Date("2026-11-21T08:08:50Z"),
  };
}

function deps(found: ReturnType<typeof row> | null, runInChat: boolean) {
  const get = vi.fn(async () => new TextEncoder().encode("<p>"));
  const runFind = vi.fn(async () => (runInChat ? { id: "run-designer" } : null));
  return {
    get,
    runFind,
    deps: {
      prisma: {
        artifact: { findFirst: vi.fn(async () => found) },
        run: { findFirst: runFind },
      } as unknown as PrismaClient,
      artifacts: { get } as unknown as ArtifactStore,
    },
  };
}

describe("a file attached in a chat by another agent of the chat", () => {
  it("opens for the person, read under the agent that attached it", async () => {
    const { deps: d, runFind } = deps(row("designer", "run-designer"), true);
    await expect(
      getChatArtifact(d, owner, {
        botId: "coordinator",
        threadId: "chat-1",
        artifactId: "artifact-1",
      }),
    ).resolves.toMatchObject({ id: "artifact-1", botId: "designer", contentBase64: "PHA+" });
    expect(runFind).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "run-designer", threadId: "chat-1" }),
      }),
    );
  });

  it("keeps the chat agent's own files as before", async () => {
    const { deps: d } = deps(row("coordinator", null), false);
    await expect(
      getChatArtifact(d, owner, { botId: "coordinator", threadId: "chat-1", artifactId: "a" }),
    ).resolves.toMatchObject({ botId: "coordinator" });
  });

  it("refuses a file of another agent that was not attached in this chat", async () => {
    const { deps: d, get } = deps(row("designer", "run-elsewhere"), false);
    await expect(
      getChatArtifact(d, owner, { botId: "coordinator", threadId: "chat-1", artifactId: "a" }),
    ).rejects.toBeInstanceOf(IsolationError);
    const none = deps(null, false);
    await expect(
      getChatArtifact(none.deps, owner, {
        botId: "coordinator",
        threadId: "chat-1",
        artifactId: "a",
      }),
    ).rejects.toBeInstanceOf(IsolationError);
    expect(get).not.toHaveBeenCalled();
  });
});
