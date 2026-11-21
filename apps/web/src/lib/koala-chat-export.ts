/**
 * Koala fork, chat nella barra (21/11/2026), «Esporta» decided by the owner: a chat downloads as
 * a Markdown file a person can read on a phone, with names, roles, times and the attachments
 * listed. It is built from the messages the app already reads with the person's own rights, so
 * it holds nothing the person could not see in the chat.
 */
import type { ThreadMessage } from "@rakazo/contracts";

export type KoalaExportSpeaker = { name: string; role?: string };

export type KoalaExportInput = {
  title: string;
  /** «Chat con Mario» and the like, under the title. */
  subtitle: string;
  exportedAt: Date;
  locale: string;
  messages: readonly ThreadMessage[];
  /** An agent's name and role by its id; a person's name comes with the message. */
  agent: (botId: string | undefined) => KoalaExportSpeaker;
  labels: { exported: string; attachments: string; you: string; system: string };
  meId?: string;
};

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

function speaker(message: ThreadMessage, input: KoalaExportInput): string {
  if (message.role === "system") return input.labels.system;
  if (message.role === "user") {
    if (message.author && message.author.id !== input.meId) return oneLine(message.author.name);
    return input.labels.you;
  }
  const who = input.agent(message.botId);
  const role = who.role?.trim();
  return role ? `${oneLine(who.name)} (${oneLine(role)})` : oneLine(who.name);
}

/** The text a message shows, without the app's inner blocks (tools, steps, progress). */
function body(message: ThreadMessage): string {
  return message.blocks
    .flatMap((block) => {
      if (block.kind === "text") return [block.text.trim()];
      if (block.kind === "card")
        return [block.lines.map((line) => `${line.k}: ${line.v}`).join("\n")];
      return [];
    })
    .filter(Boolean)
    .join("\n\n");
}

function attachments(message: ThreadMessage): string[] {
  return message.blocks.flatMap((block) =>
    block.kind === "file" || block.kind === "image" ? [oneLine(block.name)] : [],
  );
}

export function koalaChatMarkdown(input: KoalaExportInput): string {
  const time = (iso: string) =>
    new Date(iso).toLocaleString(input.locale, {
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  const lines = [
    `# ${oneLine(input.title)}`,
    "",
    oneLine(input.subtitle),
    "",
    `${input.labels.exported}: ${time(input.exportedAt.toISOString())}`,
    "",
  ];
  for (const message of [...input.messages].sort((a, b) => a.seq - b.seq)) {
    const text = body(message);
    const files = attachments(message);
    if (!text && !files.length) continue;
    lines.push("---", "", `**${speaker(message, input)}** · ${time(message.createdAt)}`, "");
    if (text) lines.push(text, "");
    if (files.length) {
      lines.push(`${input.labels.attachments}:`);
      for (const file of files) lines.push(`- ${file}`);
      lines.push("");
    }
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

/** A file name from the chat's title: letters, digits and dashes. */
export function koalaExportFileName(title: string, day: Date): string {
  const base =
    title
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60)
      .toLowerCase() || "chat";
  return `${base}-${day.toISOString().slice(0, 10)}.md`;
}

/** Saves the text as a file the browser downloads (on a phone, the share sheet offers it). */
export function koalaDownloadText(fileName: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
