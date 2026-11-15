/** Unset keeps the upstream Auto behavior; invalid values stop either process at startup. */
export function koalaDefaultApprovalMode(source: NodeJS.ProcessEnv): "ask" | "auto" | undefined {
  const value = source.KOALA_DEFAULT_APPROVAL_MODE?.trim();
  if (!value) return undefined;
  if (value !== "ask" && value !== "auto") {
    throw new Error("KOALA_DEFAULT_APPROVAL_MODE must be ask or auto");
  }
  return value;
}

/** Saved account/space choices take precedence over the installation's starting point. */
export function koalaApprovalPreference(
  row: { enabled: boolean; skipApprovals: boolean } | null | undefined,
  mode?: "ask" | "auto",
): { enabled: boolean; skipApprovals: boolean } {
  return { enabled: row?.enabled ?? mode !== "ask", skipApprovals: row?.skipApprovals ?? false };
}
