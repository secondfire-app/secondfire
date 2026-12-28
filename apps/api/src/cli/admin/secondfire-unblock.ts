import { unblockNumber } from "@secondfire/adapters";
import type { AdminCommand } from "./admin-command.js";
import { AdminCommandError } from "./admin-command.js";

export const unblockCommand: AdminCommand = {
  path: ["phone", "unblock"],
  usage: "<space-id> <approving-user-id> --confirm",
  flags: ["confirm"],
  parse(args, flags) {
    const [spaceId, userId] = args;
    if (!spaceId || !userId || args.length !== 2 || !flags.confirm) return null;
    return async ({ prisma }) => {
      const member = await prisma.spaceMember.findFirst({
        where: { spaceId, userId },
        select: { role: true },
      });
      if (!member?.role.split(",").some((role) => ["owner", "admin"].includes(role.trim())))
        throw new AdminCommandError("A Space owner or administrator must approve.");
      if (process.stdin.isTTY)
        throw new AdminCommandError("Pipe a single number on standard input.");
      let number = "";
      for await (const chunk of process.stdin) {
        number += chunk;
        if (number.length > 32) throw new AdminCommandError("Expected one international number.");
      }
      if (!/^\+[1-9]\d{6,14}$/.test(number.trim()))
        throw new AdminCommandError("Expected one international number.");
      const removed = await unblockNumber(prisma, spaceId, number.trim(), userId);
      return { text: removed ? "Block removed." : "No matching block.", json: { removed } };
    };
  },
};
