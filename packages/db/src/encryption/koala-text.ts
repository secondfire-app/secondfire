import {
  ContentDecryptionError,
  ciphertextKeyId,
  decryptText,
  encryptText,
} from "./content-crypto.js";
import { contentEncryptionOf } from "./content-encryption.js";

export type KoalaTextTable =
  | "koala_shared_knowledge"
  | "koala_shared_versions"
  | "koala_shared_attachments"
  | "koala_checks"
  | "koala_check_results"
  | "koala_chats"
  | "koala_clients"
  | "koala_practices"
  | "koala_sources"
  | "koala_source_passages"
  | "koala_memory_facts"
  | "koala_memory_derivations"
  | "koala_memory_episodes"
  | "koala_lessons"
  | "koala_exam_questions"
  | "koala_memory_keeper_requests"
  | "koala_memory_cleanings"
  | "koala_memory_pieces"
  | "koala_memory_writer_notes"
  | "koala_practice_messages"
  | "koala_practice_requests";

/** SQL-only Koala tables use the same envelope as Prisma. Its owner is the permanent space. */
export function koalaText(db: unknown, table: KoalaTextTable, rowId: string, spaceId: string) {
  const ring = contentEncryptionOf(db)?.ring;
  const location = (column: string) => ({ table, column, rowId, owner: spaceId });
  return {
    async seal<T extends string | null>(column: string, value: T): Promise<T> {
      if (value === null || (table === "koala_chats" && value === "")) return value;
      if (!ring?.encryptWrites) return (ciphertextKeyId(value) ? `\u200b${value}` : value) as T;
      return encryptText(await ring.current(spaceId), location(column), value) as T;
    },
    async open<T extends string | null>(column: string, value: T): Promise<T> {
      const id = ciphertextKeyId(value);
      if (!id || value === null) return value;
      const key = await ring?.byId(id);
      if (!key || key.spaceId !== spaceId) throw new ContentDecryptionError();
      return decryptText(key, location(column), value) as T;
    },
  };
}
