#!/usr/bin/env node
// Copies the attached files out of the volume, and never calls a copy whole when it is not.
import { statSync } from "node:fs";
import path from "node:path";
import {
  assertUnused,
  containers,
  helper,
  PROJECT_LABEL,
  projectOf,
  runScript,
} from "./cutover-lib.mjs";
import { databaseInUse } from "./cutover-lib-database.mjs";
import { attachedFiles } from "./cutover-lib-files.mjs";

// Reads every file back from the archive, not from the volume.
const ARTIFACTS = `cd /files/artifacts
umask 077
find . -type f -exec sha256sum {} + | LC_ALL=C sort > /backup/before-artifacts.sha256
tar --format=posix --numeric-owner -cpf /backup/before-artifacts.tar .
tar -xf /backup/before-artifacts.tar --to-command='printf "%s  %s\\n" "$(sha256sum | cut -c1-64)" "$TAR_FILENAME"' |
  LC_ALL=C sort | cmp -s - /backup/before-artifacts.sha256 ||
  { echo 'the copy is not identical to the files in the volume' >&2; exit 1; }
wc -l < /backup/before-artifacts.sha256`;
const EVERYTHING = `umask 077
tar -C /files --format=posix --sparse --numeric-owner -cpf /backup/appdata.tar .
tar -C /files --numeric-owner --compare -f /backup/appdata.tar`;

runScript({
  about: `Copies the files of a project into the folder of the backups and compares the copy: the
attached files of the previous project, or every file of the new one. Run it with the site closed.
It stops when the attached files are in an external object store, which it cannot copy.`,
  options: { of: "", backup: "", externalStoreSaved: false },
  extraHelp: `
  --of <project>              previous or new: the project the files are of (required)
  --backup <folder>           Folder of the backups (required)
  --external-store-saved      You saved the external object store yourself`,
  main(opts) {
    if (!opts.backup || !statSync(opts.backup, { throwIfNoEntry: false })?.isDirectory())
      throw new Error("Pass --backup <folder>, a folder that exists.");
    const project = projectOf(opts);
    const volume = `${project}_appdata`;
    const writing = containers([`label=${PROJECT_LABEL}=${project}`]).filter(({ service }) =>
      ["api", "worker"].includes(service),
    );
    if (writing.length)
      throw new Error(
        `Still running: ${writing.map(({ name }) => name).join(", ")}. Close the site first.`,
      );
    if (opts.of === "new") assertUnused([volume]);
    const database = databaseInUse(project, { stopped: true });
    const files = attachedFiles(opts, project, database, { stopped: true });
    console.log(files.text);
    if (files.external && !opts.externalStoreSaved)
      throw new Error(
        "Attached files are in the external object store, so a copy of the volume is not enough. Save that store, then repeat this command with --external-store-saved.",
      );
    const copy = (script) =>
      helper(opts, [`${volume}:/files:ro`, `${path.resolve(opts.backup)}:/backup`], script).trim();
    const rest = "The attached files in the external object store are not in it.";
    if (opts.of === "new") {
      copy(EVERYTHING);
      console.log(
        files.external
          ? `Copied and compared what the volume holds. ${rest}`
          : "The copy of the files is identical.",
      );
    } else if (!files.folder)
      console.log(
        `No attached file in the volume: nothing to copy.${files.external ? ` ${rest}` : ""}`,
      );
    else {
      const count = copy(ARTIFACTS);
      console.log(
        files.external
          ? `Copied and compared what the volume holds, ${count} files. ${rest}`
          : `The copy of the attached files is identical: ${count} files.`,
      );
    }
  },
});
