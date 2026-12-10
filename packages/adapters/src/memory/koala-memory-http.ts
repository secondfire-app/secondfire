import { readResponseWithin } from "@rakazo/core";

export async function memoryResponseErrorCode(response: Response, signal: AbortSignal) {
  try {
    const bytes = await readResponseWithin(response, {
      maxBytes: 4096,
      tooLargeMessage: "Memory service error response is too large.",
      signal,
    });
    const data: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return data && typeof data === "object" && "code" in data && typeof data.code === "string"
      ? data.code
      : undefined;
  } catch {
    return undefined;
  }
}
