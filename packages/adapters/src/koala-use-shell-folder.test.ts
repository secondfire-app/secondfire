import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ koalaUseOrigin: vi.fn() }));
vi.mock("@rakazo/db", async (original) => ({
  ...(await original<typeof import("@rakazo/db")>()),
  koalaUseOrigin: db.koalaUseOrigin,
}));

const { koalaUseFileInstructions } = await import("./koala-use-files.js");
// Koala fork, revisione coordinatore (21/11/2026): whether other agents are in the chat.
const dbWith = (shared: boolean) => ({ $queryRaw: vi.fn(async () => [{ shared }]) }) as never;

// Koala fork, collaudo 21/11/2026 (point 3): a private chat's files, attachments too, live in
// the chat's folder. File tools find «attachments/x.pdf» there; a shell command starts in the
// workspace and did not («ls: cannot access 'attachments'»). The instruction names the folder.
const origin = {
  spaceId: "space",
  botId: "bot",
  sourceThreadId: "thread-1",
  sourceRunId: "run",
  personal: true,
  chatScoped: true,
  fileGeneration: 0,
};
const context = { spaceId: "space", userId: "user", runId: "run", botId: "bot" } as never;
const folder = `.koala-use/chats/${Buffer.from("thread-1").toString("base64url")}`;

describe("the private chat's folder for shell commands", () => {
  beforeEach(() => db.koalaUseOrigin.mockReset());

  it("tells the shell where this chat's files and attachments are", async () => {
    db.koalaUseOrigin.mockResolvedValue(origin);
    const text = await koalaUseFileInstructions(dbWith(false), context);
    expect(text).toContain("File tools use this chat's private folder.");
    expect(text).toContain(`${folder}/attachments/`);
  });

  it("follows the chat's fresh folder after it was cleared", async () => {
    db.koalaUseOrigin.mockResolvedValue({ ...origin, fileGeneration: 2 });
    expect(await koalaUseFileInstructions(dbWith(false), context)).toContain(`${folder}.v2/`);
  });

  it("says nothing of a folder for a chat that is not private, or not the person's own", async () => {
    db.koalaUseOrigin.mockResolvedValue({ ...origin, chatScoped: false });
    expect(await koalaUseFileInstructions(dbWith(false), context)).toBeUndefined();
    db.koalaUseOrigin.mockResolvedValue({ ...origin, personal: false });
    expect(await koalaUseFileInstructions(dbWith(false), context)).not.toContain(".koala-use");
  });

  it("tells the agents of a chat with more agents where their common files are", async () => {
    db.koalaUseOrigin.mockResolvedValue(origin);
    const alone = await koalaUseFileInstructions(dbWith(false), context);
    expect(alone).not.toContain("shared/");
    const text = await koalaUseFileInstructions(dbWith(true), context);
    expect(text).toContain(`${folder}/shared/`);
    expect(text).toContain("attachments/");
  });
});
