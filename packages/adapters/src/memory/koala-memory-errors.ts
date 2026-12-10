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

export const memoryWriteRefusal = (error: unknown) =>
  error instanceof ClientError ? { error: error.message } : undefined;
