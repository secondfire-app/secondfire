import { ClientError } from "@rakazo/core";

export class MemoryStoreUnavailableError extends ClientError {
  constructor() {
    super(
      "SERVICE_UNAVAILABLE",
      "Organization memory is temporarily unavailable.",
      "MEMORY_UNAVAILABLE",
      { details: {} },
    );
  }
}

export class MemoryPersonKeyRequiredError extends ClientError {
  constructor() {
    super(
      "UNPROCESSABLE_CONTENT",
      "Ask your organization administrator to reissue your personal memory key.",
      "MEMORY_PERSON_KEY_REQUIRED",
      { details: {} },
    );
  }
}

export class MemoryTransferInProgressError extends ClientError {
  constructor() {
    super(
      "UNPROCESSABLE_CONTENT",
      "Memory is moving. Wait for the transfer to finish.",
      "MEMORY_TRANSFER_IN_PROGRESS",
      { details: {} },
    );
  }
}

export const memoryWriteRefusal = (error: unknown) =>
  error instanceof ClientError ? { error: error.message } : undefined;
