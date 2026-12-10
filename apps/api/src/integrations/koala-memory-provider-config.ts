import type { Actor, SettingsScope } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { pilotWorkspaceInsider } from "@rakazo/koala-pilot/data-levels";
import type { serializeSpaceMemoryConfig } from "./memory-provider-config.js";

type Serializer = typeof serializeSpaceMemoryConfig;
type SavedConfig = Omit<Parameters<Serializer>[0], "updatedAt"> & { savedAt: Date };

export async function hideSpaceProviderFromGuest(
  { prisma }: { prisma: PrismaClient },
  actor: Actor,
  scope: SettingsScope,
  saved: SavedConfig | null,
  serialize: Serializer,
) {
  if (!saved) return null;
  const config = serialize({ ...saved, updatedAt: saved.savedAt });
  if (scope === "space" && !(await pilotWorkspaceInsider(prisma, actor))) {
    return { ...config, settings: {}, connectionLabel: undefined };
  }
  return config;
}
