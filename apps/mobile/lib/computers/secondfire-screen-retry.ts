import { errorStatus, retryDelayMs } from "@secondfire/core";

const SCREEN_READ_BACKOFF_MS = 4_000;
const SCREEN_READ_MAX_BACKOFF_MS = 30_000;

export function isComputerReadRefusal(error: unknown): boolean {
  const status = errorStatus(error);
  return status === 401 || status === 403 || status === 404;
}

export function createScreenReadBackoff() {
  let until = 0;
  let delay = SCREEN_READ_BACKOFF_MS;
  return {
    waiting: () => Date.now() < until,
    defer(error: unknown) {
      const status = errorStatus(error);
      if (status === undefined || status < 400 || status >= 500 || isComputerReadRefusal(error)) {
        return false;
      }
      until = Date.now() + retryDelayMs(error, delay);
      delay = Math.min(delay * 2, SCREEN_READ_MAX_BACKOFF_MS);
      return true;
    },
    reset() {
      until = 0;
      delay = SCREEN_READ_BACKOFF_MS;
    },
  };
}
