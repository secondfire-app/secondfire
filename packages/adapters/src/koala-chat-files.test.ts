import { createHash } from "node:crypto";
import type { ComputerFileEntry } from "@rakazo/adapter-kit";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Koala fork, revisione della chat del Coordinatore (21/11/2026): the Designer, added to the
 * owner's chat with the Coordinator, could not read the files the Coordinator saved for it
 * («File not found»), and list_files answered «sandbox file listing failed: 404». Invented data.
 */
const disks = vi.hoisted(
  () => new Map<string, Map<string, { bytes: Uint8Array; modified: number }>>(),
);
const store = vi.hoisted(
  () =>
    [] as Array<{
      id: string;
      name: string;
      hash: string;
      size: number;
      storageKey: string;
      mimeType: string;
      botId: string;
      bytes: Uint8Array;
    }>,
);
const state = vi.hoisted(() => ({ chatScoped: true, agents: true, clock: 1000 }));

vi.mock("@rakazo/db", async (original) => ({
  ...(await original<typeof import("@rakazo/db")>()),
  koalaUseOrigin: vi.fn(async () => ({
    spaceId: "space-1",
    botId: "bot",
    sourceThreadId: "chat-1",
    sourceRunId: "run",
    chatScoped: state.chatScoped,
    personal: true,
    fileGeneration: 0,
  })),
}));
vi.mock("./koala-use-files.js", () => {
  const disk = (workspace: { botId: string }) => {
    if (!disks.has(workspace.botId)) disks.set(workspace.botId, new Map());
    return disks.get(workspace.botId)!;
  };
  return {
    koalaUseListFiles: vi.fn(
      async (_sandbox: unknown, workspace: { botId: string }, folder: string) => {
        const entries = new Map<string, ComputerFileEntry>();
        for (const [file, value] of disk(workspace)) {
          if (!file.startsWith(`${folder}/`)) continue;
          const [head, ...rest] = file.slice(folder.length + 1).split("/");
          const child = `${folder}/${head}`;
          entries.set(
            child,
            rest.length
              ? { path: child, kind: "dir", size: 0 }
              : {
                  path: child,
                  kind: "file",
                  size: value.bytes.byteLength,
                  modified: value.modified,
                },
          );
        }
        return [...entries.values()];
      },
    ),
    koalaUseReadFile: vi.fn(
      async (_sandbox: unknown, workspace: { botId: string }, file: string) => {
        const found = disk(workspace).get(file);
        if (!found) throw new Error("File not found");
        return found.bytes;
      },
    ),
    koalaUseWriteFile: vi.fn(
      async (_sandbox: unknown, workspace: { botId: string }, file: string, bytes: Uint8Array) => {
        state.clock += 1;
        disk(workspace).set(file, { bytes, modified: state.clock });
      },
    ),
  };
});
vi.mock("./storage/thread-artifacts.js", () => ({
  materializeEarlierFiles: vi.fn(async () => []),
  attachWorkspaceFileToThread: vi.fn(
    async (_deps: unknown, input: { name: string; bytes: Uint8Array; botId: string }) => {
      const id = `artifact-${store.length + 1}`;
      store.push({
        id,
        name: input.name,
        hash: createHash("sha256").update(input.bytes).digest("hex"),
        size: input.bytes.byteLength,
        storageKey: `key-${id}`,
        mimeType: "text/markdown",
        botId: input.botId,
        bytes: input.bytes,
      });
      return { artifactId: id };
    },
  ),
}));

const { koalaChatFilesDown, koalaChatFilesUp } = await import("./koala-chat-files.js");
const { materializeEarlierFiles } = await import("./storage/thread-artifacts.js");
const { koalaUseListFiles } =
  await vi.importActual<typeof import("./koala-use-files.js")>("./koala-use-files.js");

const prisma = {
  $queryRaw: vi.fn(async (strings: TemplateStringsArray) => {
    const sql = strings.join("?");
    if (sql.includes("koala_chats_agents")) return [{ shared: state.agents }];
    if (sql.includes("DISTINCT ON")) {
      const latest = new Map<string, (typeof store)[number]>();
      for (const row of store) latest.set(row.name, row);
      return [...latest.values()];
    }
    if (sql.includes("LIMIT"))
      return [{ id: "upload-1", name: "logo.png", mimeType: "image/png", size: 3 }];
    return [];
  }),
};
const deps = {
  prisma: prisma as never,
  artifacts: {
    get: vi.fn(async (key: string) => store.find((row) => row.storageKey === key)!.bytes),
  } as never,
  sandbox: {} as never,
};
const workspace = (botId: string) => ({
  prisma: prisma as never,
  botId,
  computerMode: "dedicated" as const,
  computer: async () => ({ id: `computer-${botId}` }) as never,
  context: {
    operationId: "op",
    spaceId: "space-1",
    userId: "owner-1",
    botId,
    runId: `run-${botId}`,
    signal: new AbortController().signal,
  } as never,
});
const text = (value: string) => new TextEncoder().encode(value);
const read = (botId: string, file: string) =>
  new TextDecoder().decode(disks.get(botId)?.get(file)?.bytes);

describe("the shared folder of a chat with more agents", () => {
  beforeEach(() => {
    disks.clear();
    store.length = 0;
    state.chatScoped = true;
    state.agents = true;
  });

  it("gives the Designer the brief the Coordinator saved, and the chat's attachments", async () => {
    disks.set(
      "coordinatore",
      new Map([["shared/consegne/01-designer.md", { bytes: text("# Brief"), modified: 1 }]]),
    );
    await expect(koalaChatFilesUp(deps, workspace("coordinatore"), "chat-1")).resolves.toEqual({
      handed: 1,
    });
    await expect(koalaChatFilesDown(deps, workspace("designer"), "chat-1")).resolves.toEqual({
      copied: 1,
    });
    expect(read("designer", "shared/consegne/01-designer.md")).toBe("# Brief");
    expect(materializeEarlierFiles).toHaveBeenCalledWith(
      expect.anything(),
      [expect.objectContaining({ kind: "file", artifactId: "upload-1" })],
      expect.objectContaining({ computerMode: "dedicated" }),
    );
  });

  it("brings the Designer's change back to the Coordinator, and hands back only what changed", async () => {
    disks.set(
      "coordinatore",
      new Map([["shared/design/manuale.md", { bytes: text("v1"), modified: 1 }]]),
    );
    await koalaChatFilesUp(deps, workspace("coordinatore"), "chat-1");
    await koalaChatFilesDown(deps, workspace("designer"), "chat-1");
    await expect(koalaChatFilesUp(deps, workspace("designer"), "chat-1")).resolves.toEqual({
      handed: 0,
    });
    disks
      .get("designer")!
      .set("shared/design/manuale.md", { bytes: text("v2 del Designer"), modified: 99 });
    await expect(koalaChatFilesUp(deps, workspace("designer"), "chat-1")).resolves.toEqual({
      handed: 1,
    });
    await koalaChatFilesDown(deps, workspace("coordinatore"), "chat-1");
    expect(read("coordinatore", "shared/design/manuale.md")).toBe("v2 del Designer");
  });

  it("never overwrites a change the agent has not handed back yet", async () => {
    disks.set("coordinatore", new Map([["shared/nota.md", { bytes: text("uno"), modified: 1 }]]));
    await koalaChatFilesUp(deps, workspace("coordinatore"), "chat-1");
    await koalaChatFilesDown(deps, workspace("designer"), "chat-1");
    disks.get("designer")!.set("shared/nota.md", { bytes: text("mia modifica"), modified: 500 });
    disks.get("coordinatore")!.set("shared/nota.md", { bytes: text("due"), modified: 600 });
    await koalaChatFilesUp(deps, workspace("coordinatore"), "chat-1");
    await koalaChatFilesDown(deps, workspace("designer"), "chat-1");
    expect(read("designer", "shared/nota.md")).toBe("mia modifica");
  });

  it("leaves files with changed bytes or unverifiable paths off the receiving computer", async () => {
    disks.set("coordinatore", new Map([["shared/nota.md", { bytes: text("vero"), modified: 1 }]]));
    await koalaChatFilesUp(deps, workspace("coordinatore"), "chat-1");
    const artifact = store[0]!;
    artifact.bytes = text("altro");
    expect(await koalaChatFilesDown(deps, workspace("designer"), "chat-1")).toEqual({ copied: 0 });
    artifact.bytes = text("falso".slice(0, 4));
    expect(await koalaChatFilesDown(deps, workspace("designer"), "chat-1")).toEqual({ copied: 0 });
    artifact.bytes = text("vero");
    artifact.name = "fuori.md";
    expect(await koalaChatFilesDown(deps, workspace("designer"), "chat-1")).toEqual({ copied: 0 });
    expect(read("designer", "shared/nota.md")).toBe("");
  });

  it("does nothing in a chat with one agent or in a chat that is not private", async () => {
    disks.set("coordinatore", new Map([["shared/x.md", { bytes: text("x"), modified: 1 }]]));
    state.agents = false;
    await expect(koalaChatFilesUp(deps, workspace("coordinatore"), "chat-1")).resolves.toEqual({
      handed: 0,
    });
    state.agents = true;
    state.chatScoped = false;
    await expect(koalaChatFilesUp(deps, workspace("coordinatore"), "chat-1")).resolves.toEqual({
      handed: 0,
    });
    expect(store).toHaveLength(0);
  });
});

describe("list_files on a folder that is not there", () => {
  it("answers with an empty folder, not «sandbox file listing failed: 404»", async () => {
    const sandbox = {
      listFiles: vi.fn(async () => {
        throw new Error("sandbox file listing failed: 404");
      }),
    };
    await expect(
      koalaUseListFiles(
        sandbox as never,
        {
          botId: "designer",
          computerMode: "dedicated",
          computer: async () => ({ id: "c" }) as never,
          context: {
            operationId: "op",
            spaceId: "s",
            userId: "u",
            signal: new AbortController().signal,
          } as never,
        },
        "shared/sito-koala/ricerca",
      ),
    ).resolves.toEqual([]);
  });
});
