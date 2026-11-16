import type { AdapterContext } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import { runAsSystem } from "@rakazo/db";

const PATH_FIELDS = ["path", "document", "from", "to", "folder", "directory"];
const UNAVAILABLE = "Memory result unavailable within your boundaries.";
function explicitPaths(value: unknown): string[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const row = value as Record<string, unknown>;
  return [
    ...PATH_FIELDS.flatMap((key) => {
      const field = row[key];
      return typeof field === "string" ? [field] : explicitPaths(field);
    }),
    ...(Array.isArray(row.documents) ? row.documents.flatMap(explicitPaths) : []),
  ];
}
function folder(path: string): string | null {
  // Resolve dot segments before selecting the folder; reject paths escaping the root.
  if (path.includes("\\") || path.includes("\0") || /^[a-z][a-z0-9+.-]*:/i.test(path)) return null;
  const parts = path
    .normalize("NFC")
    .toLowerCase()
    .split("/")
    .filter((part) => part && part !== ".");
  const canonical: string[] = [];
  for (const part of parts) {
    if (part !== "..") canonical.push(part);
    else if (canonical.length) canonical.pop();
    else return null;
  }
  return canonical[0] ?? "";
}

/** Re-check the requester's folder access immediately before each remote call. */
export async function koalaMemoryConnectorBoundary(
  db: PrismaClient,
  context: Pick<AdapterContext, "spaceId" | "userId">,
) {
  const [scope] = await runAsSystem(
    "resolve shared-memory connector folder boundaries",
    () =>
      db.$queryRaw<Array<{ allowed: boolean; denied: string[] }>>`
      SELECT koala_can_see_memory_folder(${context.spaceId},'',${context.userId}) AS allowed,
        ARRAY(SELECT DISTINCT folder FROM koala_access_memory_folders
          WHERE "spaceId"=${context.spaceId}
            AND NOT koala_can_see_memory_folder("spaceId",folder,${context.userId})) AS denied`,
  );
  const denied = new Set(scope?.denied ?? []);
  const permitted = (path: string) => {
    const root = folder(path);
    return scope?.allowed === true && root !== null && !denied.has(root);
  };
  return {
    allows(args: Record<string, unknown>) {
      // No receipt-size cap: every document and both move endpoints must pass.
      return scope?.allowed === true && explicitPaths(args).every(permitted);
    },
    filter(result: unknown, args: Record<string, unknown>): unknown {
      if (!scope?.allowed) return { isError: true, content: [{ type: "text", text: UNAVAILABLE }] };
      if (!denied.size) return result;
      const explicit = explicitPaths(args).some((path) => folder(path) !== "");
      function visit(value: unknown, depth = 0, identified = explicit): unknown {
        if (depth > 32) return undefined;
        if (Array.isArray(value))
          return value
            .map((item) => visit(item, depth + 1, identified))
            .filter((item) => item !== undefined);
        if (typeof value === "string") return identified ? value : undefined;
        if (!value || typeof value !== "object") return value;
        const row = value as Record<string, unknown>;
        // Container collections are filtered per entry, not dropped as a whole.
        const ownPaths = explicitPaths({ ...row, documents: undefined });
        if (!ownPaths.every(permitted)) return undefined;
        const scoped = identified || ownPaths.length > 0;
        if (row.type === "text" && typeof row.text === "string") {
          try {
            return {
              ...row,
              text: JSON.stringify(visit(JSON.parse(row.text), depth + 1, scoped)) ?? "[]",
            };
          } catch {
            return scoped ? row : { type: "text", text: UNAVAILABLE };
          }
        }
        if (row.type && !["text"].includes(String(row.type)) && !scoped) return undefined;
        return Object.fromEntries(
          Object.entries(row).flatMap(([key, child]) => {
            if (["total", "totalCount", "count", "nextCursor"].includes(key)) return [];
            if (key === "links" && Array.isArray(child))
              return [[key, child.filter((link) => typeof link === "string" && permitted(link))]];
            const visible = visit(child, depth + 1, scoped);
            return visible === undefined ? [] : [[key, visible]];
          }),
        );
      }
      return visit(result);
    },
  };
}
