/** Prefix distinguishing a short confirmed-command claim from an interactive user takeover lease. */
export const CONFIRMED_COMMAND_LEASE_PREFIX = "cmd_";

export function isConfirmedCommandLease(leaseId: string | null | undefined): boolean {
  return typeof leaseId === "string" && leaseId.startsWith(CONFIRMED_COMMAND_LEASE_PREFIX);
}
