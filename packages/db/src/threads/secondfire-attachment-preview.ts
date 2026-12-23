export function attachmentPreview(blocks: readonly unknown[]): string {
  for (const block of blocks) {
    if (!block || typeof block !== "object" || !("kind" in block)) continue;
    if (block.kind !== "file" && block.kind !== "image") continue;
    if (!("name" in block) || typeof block.name !== "string") continue;
    const name = block.name.trim().replace(/\s+/g, " ");
    if (name) return `📎 ${name}`;
  }
  return "";
}
