/** Explicit handles refer to existing documents; ordinary names still save in the current chat. */
export function koalaUseExplicitMemoryPath(path: string) {
  if (path.startsWith("@common/")) return path.slice("@common/".length);
  const chat = /^@chats\/([^/]+)\/(.+)$/.exec(path);
  if (chat) return `koala-use/${Buffer.from(chat[1]!).toString("base64url")}/${chat[2]}`;
  if (path.startsWith("koala-use/")) return path;
  return undefined;
}

export function koalaUseMemoryHandle(path: string, threadId: string | null) {
  if (!threadId) return `@common/${path}`;
  const prefix = `koala-use/${Buffer.from(threadId).toString("base64url")}/`;
  return `@chats/${threadId}/${path.startsWith(prefix) ? path.slice(prefix.length) : path}`;
}
