import type { MessageBlock } from "@rakazo/contracts";
import { describe, expect, it, vi } from "vitest";
import { encodeRunCode } from "../secrets/bot-secrets.js";
import { EncryptedSecretStore } from "../secrets/secrets.js";
import { retainRunConversation } from "./conversation-memory.js";

type RetainDeps = Parameters<typeof retainRunConversation>[0];

const at = (second: number) => new Date(Date.UTC(2026, 10, 1, 10, 0, second));
function message(
  row: {
    id: string;
    seq: number;
    role: string;
    blocks?: MessageBlock[];
    authorUserId?: string;
    botId?: string;
    runId?: string;
  },
  text?: string,
) {
  return {
    blocks: text === undefined ? [] : [{ kind: "text", text }],
    createdAt: at(row.seq),
    authorUserId: null,
    clientNonce: null,
    ...row,
  };
}

function harness({
  sourceMessageId,
  messages: [source, reply],
}: {
  sourceMessageId: string;
  messages: [ReturnType<typeof message>, ReturnType<typeof message>];
}) {
  const prisma = {
    run: {
      findUnique: async () => ({
        id: "run-1",
        botId: "bot-1",
        spaceId: "space-1",
        userId: "user-1",
        threadId: "thread-1",
        sourceMessageId,
      }),
    },
    thread: {
      findUnique: async () => ({
        botId: "bot-1",
        spaceId: "space-1",
        groupId: null,
        historyCompactionGeneration: 3,
      }),
    },
    message: {
      findFirst: async () => source,
      findMany: async ({ where }: { where: { runId?: string } }) =>
        where.runId ? [reply] : [source, reply],
    },
    bot: { findUnique: async () => ({ name: "Ada", memoryScope: null }) },
    user: { findMany: async () => [] },
    spaceMember: { count: async () => 1 },
  };
  const provider = {
    connectionIdentity: "connection-1",
    retainConversation: vi.fn(async () => ({ ok: true, value: {} })),
  };
  const deps = {
    prisma,
    jobs: { enqueue: vi.fn(async () => undefined) },
    memoryProviders: {
      resolve: async () => ({ provider, defaultScope: "isolated" }),
    },
  } as unknown as RetainDeps;
  return { deps, prisma, provider };
}

const turn = (role: "user" | "assistant", content: string, second: number) => ({
  role,
  content,
  timestamp: at(second).toISOString(),
});

describe("retainRunConversation with Koala permissions", () => {
  it("keeps a completed turn with a restricted attachment out of external memory", async () => {
    const { deps, prisma, provider } = harness({
      sourceMessageId: "m-1",
      messages: [
        message({
          id: "m-1",
          seq: 1,
          role: "user",
          blocks: [
            { kind: "text", text: "Review this sample." },
            {
              kind: "file",
              artifactId: "reserved-file",
              name: "sample.txt",
              mimeType: "text/plain",
              size: 12,
            },
          ],
        }),
        message({ id: "r-2", seq: 2, role: "bot", botId: "bot-1", runId: "run-1" }, "Reviewed."),
      ],
    });
    const lookup = vi.fn(async (_query: TemplateStringsArray, ids: string[]) =>
      ids.includes("reserved-file") ? [{ level: "riservato" }] : [],
    );
    Object.assign(prisma, { $queryRaw: lookup });
    vi.stubEnv("KOALA_PILOT", "1");
    try {
      await retainRunConversation(deps, "run-1");
      expect(lookup).toHaveBeenCalledOnce();
      expect(provider.retainConversation).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("skips conversation retention when the speaker is a guest in the space (D4)", async () => {
    const { deps, prisma, provider } = harness({
      sourceMessageId: "m-ivo",
      messages: [
        message(
          { id: "m-ivo", seq: 1, role: "user" },
          "Salve Studio Acero, a che punto è la pratica?",
        ),
        message(
          { id: "r-ivo", seq: 2, role: "bot", botId: "bot-1", runId: "run-1" },
          "La pratica di Ivo nello Sportello è in lavorazione.",
        ),
      ],
    });
    const lookup = vi.fn(async (strings: TemplateStringsArray) =>
      strings.join(" ").includes("secondfire_pilot_insider") ? [{ allowed: false }] : [],
    );
    Object.assign(prisma, { $queryRaw: lookup });
    vi.stubEnv("KOALA_PILOT", "1");
    try {
      await retainRunConversation(deps, "run-1");
      expect(provider.retainConversation).not.toHaveBeenCalled();
      expect(deps.jobs.enqueue).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("redacts protected secrets from retained conversation turns through secretStore", async () => {
    const secret = "acero-secret-7731";
    const { deps, prisma, provider } = harness({
      sourceMessageId: "m-ada",
      messages: [
        message(
          { id: "m-ada", seq: 1, role: "user", authorUserId: "user-2" },
          `Ada per Studio Acero: usa il codice ${secret} solo in locale.`,
        ),
        message(
          { id: "r-ada", seq: 2, role: "bot", botId: "bot-1", runId: "run-1" },
          `Ricevuto, non ripeto ${secret}.`,
        ),
      ],
    });
    const secretStore = new EncryptedSecretStore("test-only-encryption-key");
    const stored = await secretStore.put(
      encodeRunCode("https://acero.example.test", secret),
      {
        operationId: "op-acero",
        traceId: "tr-acero",
        spaceId: "space-1",
        userId: "user-1",
        signal: new AbortController().signal,
      },
      { recordId: "sec-acero-1" },
    );
    Object.assign(prisma, {
      spaceSettingOverride: { findUnique: vi.fn(async () => null) },
      vaultCredential: { findMany: vi.fn(async () => []) },
      secret: {
        findMany: vi.fn(async ({ where }: { where: { kind?: { in?: string[] } } }) =>
          where.kind?.in?.includes("run-code:run-1")
            ? [{ id: stored.id, ciphertext: stored.ciphertext }]
            : [],
        ),
      },
    });
    await retainRunConversation({ ...deps, secretStore }, "run-1");
    expect(provider.retainConversation).toHaveBeenCalledWith(
      expect.objectContaining({
        turns: [
          turn("user", "Ada per Studio Acero: usa il codice [redacted] solo in locale.", 1),
          turn("assistant", "Ricevuto, non ripeto [redacted].", 2),
        ],
      }),
      expect.anything(),
    );
  });
});
