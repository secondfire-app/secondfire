// Finds where the attached files of an installation really are, and copies those in its volume.
//
// The app keeps them in the folder "artifacts" of the volume, made at the first upload, or in an
// external object store. Every row of the database says which: a key in the store starts with
// "object:", and the transcript of a meeting has no file at all.
import { helper, listed, volumeExists } from "./cutover-lib.mjs";
import { environmentsInUse, query } from "./cutover-lib-database.mjs";

const TARGET = ["OBJECT_STORAGE_BUCKET", "OBJECT_STORAGE_ENDPOINT", "OBJECT_STORAGE_PREFIX"];
/** Bucket, endpoint and prefix, or nothing when the store is off. */
const store = (environment = {}) => {
  const target = TARGET.map((key) => environment[key]?.trim() ?? "");
  return target[0] ? target.join("\n") : "";
};

/** Refuses files that would start the app on another store, where nobody finds the attachments. */
export function requireStore(stack, environments) {
  const stores = new Set([
    ...environments.map(store),
    ...["api", "worker"].map((service) => store(stack.services[service]?.environment)),
  ]);
  if (stores.size > 1)
    throw new Error(
      `api, worker and the files you passed do not all use the same store for the attached files. Compare ${listed(TARGET)}.`,
    );
}

/** What this copy cannot hold, given the attachments the database knows. */
export function judgeFiles({ external, storeOn, local, found, folder }) {
  if (local && !found)
    throw new Error(
      `The database knows ${local} attached files that should be in the volume, but ${folder ? "none of them is there" : 'the folder "artifacts" is missing'}. Find out where they are first.`,
    );
  return {
    folder,
    external: external > 0 || storeOn,
    text: [
      `Attached files in the volume: ${found}.`,
      ...(local > found ? [`Note: ${local - found} more should be there but are missing.`] : []),
      ...(external || storeOn
        ? [
            `Attached files in the external object store: ${external}. No script here saves them: save that store yourself, with the site closed.`,
          ]
        : []),
    ].join("\n"),
  };
}

/** Compares the attachments that the database knows with the files in the volume of a project. */
export function attachedFiles(opts, project, database, { stopped = false } = {}) {
  const rows = query(
    database,
    `SELECT DISTINCT CASE WHEN "storageKey" LIKE 'object:%' THEN 'external' ELSE 'local' END
       || ' ' || "spaceId" || '/' || "storageKey"
     FROM (SELECT "spaceId", "storageKey" FROM public.artifacts
       UNION ALL SELECT "spaceId", "storageKey" FROM public.page_images) known
     WHERE "storageKey" NOT LIKE 'meeting-transcript:%'`,
  );
  const local = rows.filter((row) => row.startsWith("local ")).map((row) => row.slice(6));
  const volume = `${project}_appdata`;
  // Docker would make an empty volume of that name, and the files would look lost.
  if (!volumeExists(volume)) throw new Error(`The volume ${volume} does not exist.`);
  const [folder, found] = helper(
    opts,
    [`${volume}:/files:ro`],
    `found=0
     while IFS= read -r name; do [ ! -f "/files/artifacts/$name" ] || found=$((found + 1)); done
     [ -d /files/artifacts ] && echo "yes $found" || echo "no $found"`,
    local.map((name) => `${name}\n`).join(""),
  )
    .trim()
    .split(" ");
  return judgeFiles({
    external: rows.length - local.length,
    storeOn: environmentsInUse(project, { stopped }).some((environment) => store(environment)),
    local: local.length,
    found: Number(found),
    folder: folder === "yes",
  });
}
