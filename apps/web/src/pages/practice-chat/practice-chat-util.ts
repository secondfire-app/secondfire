import type { RpcClient } from "../../lib/query/rpc";
import type { PracticeChatTarget } from "./PracticeChat";

/** Koala fork, chat di pratica: small helpers shared by the chat's sections. */

/** A file chosen by the person, as base64 for the upload call. */
export function readFileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("lettura non riuscita"));
    reader.onload = () => {
      const value = String(reader.result ?? "");
      resolve(value.slice(value.indexOf(",") + 1));
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Downloads a document of the practice: read now, after the database's check, and handed to
 * the browser as a local file. No link to the server outlives the click.
 */
export async function downloadPracticeFile(
  rpc: RpcClient,
  target: PracticeChatTarget,
  versionId: string,
) {
  const file = await rpc.practiceChat.download({ ...target, versionId });
  const bytes = Uint8Array.from(atob(file.contentBase64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: file.mimeType }));
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = file.fileName;
    anchor.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }
}

/** Today's time, or the day for older moments, in Italian. */
export function usePracticeTime() {
  return (value: string) => {
    const date = new Date(value);
    const today = new Date().toDateString() === date.toDateString();
    return today
      ? date.toLocaleTimeString("it", { hour: "2-digit", minute: "2-digit" })
      : date.toLocaleDateString("it", { day: "numeric", month: "short" });
  };
}
