import path from "node:path";

/** Generation zero preserves installed files; clearing a chat switches to a fresh private folder. */
export function koalaUseChatFolder(home: string, threadId: string, generation = 0) {
  const key = Buffer.from(threadId).toString("base64url");
  return path.posix.join(
    home,
    ".koala-use",
    "chats",
    generation > 0 ? `${key}.v${generation}` : key,
  );
}
