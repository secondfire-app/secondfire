import { ClientError } from "@secondfire/core";

export class MemoryStoreUnavailableError extends ClientError {
  constructor(
    message = "Organization memory is temporarily unavailable.",
    code = "MEMORY_UNAVAILABLE",
  ) {
    super("SERVICE_UNAVAILABLE", message, code, { details: {} });
  }
}

export const memoryConsentRequired = "MEMORY_CONSENT_REQUIRED";

export class MemoryConsentRequiredError extends MemoryStoreUnavailableError {
  constructor() {
    super(
      "Consent is required for external models to read your organization memory.",
      memoryConsentRequired,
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
