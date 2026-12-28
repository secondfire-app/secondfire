import { readResponseWithin } from "@secondfire/core";

export async function memoryResponseError(response: Response, signal: AbortSignal) {
  try {
    const bytes = await readResponseWithin(response, {
      maxBytes: 256 * 1024,
      tooLargeMessage: "Memory service error response is too large.",
      signal,
    });
    const data: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!data || typeof data !== "object" || !("code" in data) || typeof data.code !== "string")
      return;
    const changed =
      "changed" in data &&
      Array.isArray(data.changed) &&
      data.changed.every((key): key is string => typeof key === "string")
        ? data.changed
        : undefined;
    return { errorCode: data.code, ...(changed && { changed }) };
  } catch {
    return undefined;
  }
}
