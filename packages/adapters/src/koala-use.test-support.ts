import type { SandboxProvider } from "@rakazo/adapter-kit";

/** Legacy executor unit fixtures store bytes in memory and have no links or physical filesystem.
 * Real path rejection is exercised separately with PostgreSQL and actual files and symlinks.
 */
export function withKoalaFileFixture(sandbox: SandboxProvider): SandboxProvider {
  if (sandbox && !sandbox.koalaResolveWorkspacePaths)
    sandbox.koalaResolveWorkspacePaths = async (_computer, paths) => paths;
  return sandbox;
}
