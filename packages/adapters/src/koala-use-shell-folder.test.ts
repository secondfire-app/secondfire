import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ koalaUseOrigin: vi.fn() }));
vi.mock("@rakazo/db", async (original) => ({
  ...(await original<typeof import("@rakazo/db")>()),
  koalaUseOrigin: db.koalaUseOrigin,
}));

const { koalaUseFileInstructions } = await import("./koala-use-files.js");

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
    const text = await koalaUseFileInstructions({} as never, context);
    expect(text).toContain("File tools use this chat's private folder.");
    expect(text).toContain(`${folder}/attachments/`);
  });

  it("follows the chat's fresh folder after it was cleared", async () => {
    db.koalaUseOrigin.mockResolvedValue({ ...origin, fileGeneration: 2 });
    expect(await koalaUseFileInstructions({} as never, context)).toContain(`${folder}.v2/`);
  });

  it("says nothing of a folder for a chat that is not private, or not the person's own", async () => {
    db.koalaUseOrigin.mockResolvedValue({ ...origin, chatScoped: false });
    expect(await koalaUseFileInstructions({} as never, context)).toBeUndefined();
    db.koalaUseOrigin.mockResolvedValue({ ...origin, personal: false });
    expect(await koalaUseFileInstructions({} as never, context)).not.toContain(".koala-use");
  });
});
