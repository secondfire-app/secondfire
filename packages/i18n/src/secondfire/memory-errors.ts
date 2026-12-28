import { t } from "@lingui/core/macro";
import { errorCode } from "@secondfire/core";

export function secondfireMemoryErrorText(error: unknown): string | undefined {
  switch (errorCode(error)) {
    case "MEMORY_ACCESS_ENDED":
      return t`Your memory access has ended.`;
    case "MEMORY_DOCUMENT_UNAVAILABLE":
      return t`This memory is unavailable.`;
    case "MEMORY_NOT_EDITABLE":
      return t`You cannot edit this memory.`;
    case "MEMORY_IDEMPOTENCY_CONFLICT":
      return t`This memory request was already used with different content.`;
    case "MEMORY_PLACEHOLDER_MISSING":
      return t`Keep protected placeholders when editing memory.`;
    case "MEMORY_PERSON_KEY_REQUIRED":
      return t`Ask your organization administrator to reissue your personal memory key.`;
    case "MEMORY_REVIEW_REQUIRES_GROUP":
      return t`Memory proposals need a shared group.`;
    case "MEMORY_SENSITIVITY_ABOVE_CLEARANCE":
      return t`Your clearance does not allow this memory sensitivity level.`;
    case "MEMORY_TRANSFER_IN_PROGRESS":
      return t`Memory is moving. Wait for the transfer to finish.`;
    case "MEMORY_IMPORT_IN_ARKBRAIN":
      return t`This organization keeps its memory in Arkbrain. Leave memory out of the import.`;
    case "MEMORY_SENSITIVITY_RAISED":
      return t`Memory was not saved because it contains more sensitive information.`;
    case "MEMORY_GROUP_WRITE_BOUNDARY":
      return t`This space controls where Arkbrain can write. Change the write boundary before deleting it.`;
    case "MEMORY_DELETION_UNAVAILABLE":
      return t`Organization memory deletion could not be completed. Try again.`;
    case "MEMORY_DOCUMENT_TOO_LARGE":
      return t`This memory document exceeds the 64 KB limit.`;
  }
}

/** What a document waiting for review is, in the memory move list. */
export function secondfireMemoryReviewKind(kind: string): string {
  switch (kind) {
    case "private_note":
      return t`Private note`;
    case "proposal":
      return t`Proposal`;
    case "sheet":
      return t`Sheet`;
    case "rule":
      return t`Rule`;
    case "exception":
      return t`Exception`;
    default:
      return t`Note`;
  }
}

/** Why a document stopped the memory move. */
export function secondfireMemoryReviewProblem(code: string): string {
  switch (code) {
    case "sensitivity_raised":
      return t`Contains more sensitive information`;
    case "sensitivity_above_clearance":
      return t`Its author's clearance is too low`;
    case "too_large":
      return t`Too large to move`;
    case "space_unavailable":
      return t`Its space is unavailable`;
    case "person_unavailable":
      return t`Its author is unavailable`;
    case "content_changed":
      return t`Arrived changed`;
    case "count_mismatch":
      return t`Arrived incomplete`;
    default:
      return t`Refused by Arkbrain`;
  }
}

/** Why a memory move stopped without a list of documents. */
export function secondfireMemoryMoveStopped(reason: string | null): string {
  switch (reason) {
    case "cancelled":
      return t`The move was cancelled.`;
    case "archive_failed":
      return t`The encrypted archive could not be saved. Nothing was deleted.`;
    case "base_not_empty":
      return t`Secondfire memory is not empty. Nothing was copied back.`;
    case "tenant_not_empty":
      return t`Arkbrain already holds memory for this key. Nothing was copied or deleted. Use the key of an empty Arkbrain.`;
    case "export_missing":
      return t`Arkbrain could not export part of the memory. Nothing was copied back.`;
    default:
      return t`The move stopped. Nothing was deleted.`;
  }
}
