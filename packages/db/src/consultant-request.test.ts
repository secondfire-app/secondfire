import { expect, it, vi } from "vitest";
import { consultantRequestSession, withConsultantRequest } from "./consultant-request.js";

it("shares one authoritative session lookup within a request, never across requests", async () => {
  const read = vi.fn(async () => ({ id: "session" }));
  await withConsultantRequest(() =>
    Promise.all([consultantRequestSession("token", read), consultantRequestSession("token", read)]),
  );
  expect(read).toHaveBeenCalledOnce();
  await withConsultantRequest(() => consultantRequestSession("token", read));
  expect(read).toHaveBeenCalledTimes(2);
  await consultantRequestSession("token", read);
  await consultantRequestSession("token", read);
  expect(read).toHaveBeenCalledTimes(4);
});
