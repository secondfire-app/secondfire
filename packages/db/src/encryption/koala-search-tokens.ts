import { createHmac, hkdfSync } from "node:crypto";
import type { DataKey } from "./content-crypto.js";

/**
 * Koala fork, memoria fase 3: the blind index of encrypted practice memory. Each term (an
 * Italian root, see `koalaItalianTermSet`) becomes a keyed HMAC truncated to 32 bits, with a
 * key derived from the space's data key for this purpose only. A database reader sees that two
 * rows of the same space share a root, never the root; the key never leaves the space, so
 * tokens of two spaces cannot be compared. Collisions only add a false candidate, which the
 * server drops after decryption.
 */
const INFO = "koala/memory-search/v1";

function searchKey(key: DataKey): Buffer {
  return Buffer.from(hkdfSync("sha256", key.key, Buffer.alloc(0), INFO, 32));
}

export function koalaMemorySearchTokens(key: DataKey, terms: readonly string[]): number[] {
  const hmacKey = searchKey(key);
  const tokens = new Set(
    terms.map((term) => createHmac("sha256", hmacKey).update(term).digest().readInt32BE(0)),
  );
  return [...tokens].sort((a, b) => a - b);
}
