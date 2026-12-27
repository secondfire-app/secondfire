import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import { rollbackAppointment } from "./secondfire-rollback.js";

it.each([true, false])(
  "undoes only a matching, unchanged callback write (Google: %s)",
  async (google) => {
    const key = "callback:fake",
      token = createHash("sha256").update(key).digest("hex");
    const id = google ? token : "example";
    const event = {
      id,
      etag: "one",
      "@odata.etag": "one",
      transactionId: token,
      extendedProperties: { private: { rakazoRequest: token } },
    };
    const proxy = vi
      .fn()
      .mockResolvedValueOnce({
        status: 200,
        data: { ...event, transactionId: "other", extendedProperties: undefined },
      })
      .mockResolvedValueOnce({ status: 200, data: event })
      .mockResolvedValueOnce({ status: 204 });
    expect(await rollbackAppointment(proxy, "https://example.test", google, "work", id, key)).toBe(
      false,
    );
    expect(proxy).toHaveBeenCalledOnce();
    expect(await rollbackAppointment(proxy, "https://example.test", google, "work", id, key)).toBe(
      true,
    );
    expect(proxy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        method: "DELETE",
        parameters: [{ in: "header", name: "If-Match", value: "one" }],
      }),
    );
  },
);
