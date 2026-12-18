import { errorStatus, retryDelayMs } from "@rakazo/core";

const SCREEN_BUSY_BACKOFF_MS = 4_000;
const SCREEN_BUSY_MAX_BACKOFF_MS = 30_000;

export function isComputerReadRefusal(error: unknown): boolean {
  const status = errorStatus(error);
  return status === 401 || status === 403 || status === 404;
}

export function createScreenBusyBackoff() {
  let until = 0;
  let delay = SCREEN_BUSY_BACKOFF_MS;
  return {
    waiting: () => Date.now() < until,
    defer(error: unknown) {
      if (errorStatus(error) !== 409) return false;
      until = Date.now() + retryDelayMs(error, delay);
      delay = Math.min(delay * 2, SCREEN_BUSY_MAX_BACKOFF_MS);
      return true;
    },
    reset() {
      until = 0;
      delay = SCREEN_BUSY_BACKOFF_MS;
    },
  };
}
