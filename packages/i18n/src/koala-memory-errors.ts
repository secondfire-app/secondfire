import { t } from "@lingui/core/macro";
import { errorCode } from "@rakazo/core";

export function koalaMemoryErrorText(error: unknown): string | undefined {
  switch (errorCode(error)) {
    case "MEMORY_PERSON_KEY_REQUIRED":
      return t`Ask your organization administrator to reissue your personal memory key.`;
    case "MEMORY_REVIEW_REQUIRES_GROUP":
      return t`Memory proposals need a shared group.`;
    case "MEMORY_SENSITIVITY_ABOVE_CLEARANCE":
      return t`Your clearance does not allow this memory sensitivity level.`;
    case "MEMORY_TRANSFER_IN_PROGRESS":
      return t`Memory is moving. Wait for the transfer to finish.`;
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
