import { expect, it, vi } from "vitest";
import { consultantRequestAccount, withConsultantRequest } from "./consultant-request.js";

it("memoizes account classification only until the request finishes", async () => {
  const read = vi.fn(async () => true);
  let resume!: () => void;
  let detached!: Promise<boolean>;
  const wait = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await withConsultantRequest(async () => {
    await Promise.all([
      consultantRequestAccount("user", read),
      consultantRequestAccount("user", read),
    ]);
    detached = (async () => {
      await wait;
      return consultantRequestAccount("user", read);
    })();
  });
  expect(read).toHaveBeenCalledOnce();
  read.mockResolvedValue(false);
  resume();
  expect(await detached).toBe(false);
  expect(read).toHaveBeenCalledTimes(2);
});
