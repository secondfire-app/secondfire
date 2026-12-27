import { expect, it } from "vitest";
import { parseAdminArgs } from "./commands.js";

it("requires confirmation and a Space administrator before reading private input", async () => {
  const args = ["phone", "unblock", "space", "member"];
  expect(parseAdminArgs(args)).toBeNull();
  const command = parseAdminArgs([...args, "--confirm"]);
  expect(command).not.toBeNull();
  await expect(
    command!.run({
      prisma: { spaceMember: { findFirst: async () => ({ role: "member" }) } },
    } as never),
  ).rejects.toThrow("A Space owner");
});
