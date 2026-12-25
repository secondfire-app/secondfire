#!/usr/bin/env node
// Read-only checks to run while the previous version is still up, before the cutover.
import { readFileSync } from "node:fs";
import {
  checkServices,
  envKeys,
  imageExists,
  listed,
  loadStack,
  missingSources,
  readRecord,
  runDocker,
  runScript,
} from "./cutover-lib.mjs";
import {
  databaseInUse,
  environmentsInUse,
  requireDatabase,
  requireOwner,
} from "./cutover-lib-database.mjs";
import { checkAddresses, findPreviousDoor, loadFrontDoor } from "./cutover-lib-door.mjs";
import { attachedFiles, requireStore } from "./cutover-lib-files.mjs";
import { describeAhead, measure, planCopy, readAhead } from "./cutover-lib-volumes.mjs";

const REQUIRED_KEYS = [
  "RAKAZO_IMAGE",
  "RAKAZO_IMAGE_TAG",
  "POSTGRES_PASSWORD",
  "POSTGRES_APP_PASSWORD",
  "SANDBOX_SUPERVISOR_TOKEN",
  "SCREEN_PROXY_SECRET",
];

/** Key names left from before the rename. The Compose files pair each new name with its old one. */
function previousNames(keys, composeFiles) {
  const prefixes = new Set();
  for (const file of composeFiles)
    for (const [, suffix, old] of readFileSync(file, "utf8").matchAll(
      /\$\{SECONDFIRE_(\w+):?-\$\{(\w+)/g,
    ))
      if (old.endsWith(suffix)) prefixes.add(old.slice(0, -suffix.length));
  return [...keys.keys()].filter((key) =>
    [...prefixes].some((prefix) => key.replace(/^EXPO_PUBLIC_/, "").startsWith(prefix)),
  );
}

runScript({
  about: "Checks that the cutover can run. Changes nothing and never prints a value.",
  options: { minFreeGb: 3 },
  extraHelp: "\n  --min-free-gb <n>           Space to keep free after the copy (default: 3)",
  main(opts) {
    console.log(`Docker ${runDocker(["version", "--format", "{{.Server.Version}}"])}`);
    console.log(`Compose ${runDocker(["compose", "version", "--short"])}`);
    if (!imageExists(opts.helperImage))
      throw new Error(
        `Image ${opts.helperImage} is missing. Run "docker pull ${opts.helperImage}".`,
      );

    const keys = envKeys(opts.envFile);
    const missing = REQUIRED_KEYS.filter((key) => !keys.get(key));
    if (missing.length)
      throw new Error(`Missing or empty in the environment file: ${missing.join(", ")}`);
    const old = previousNames(keys, opts.composeFiles);
    console.log(
      old.length
        ? `Warning: names from before the rename, still read for now: ${old.join(", ")}`
        : "The environment file has no name from before the rename.",
    );

    const source = loadStack(opts.composeFiles, opts.envFile, opts.sourceProject);
    const target = loadStack(opts.composeFiles, opts.envFile, opts.targetProject);
    const services = checkServices(opts, target);
    const database = databaseInUse(opts.sourceProject);
    requireDatabase(target, database);
    requireOwner(database);
    console.log(`Database of api and worker, today and with the new files: ${database.name}`);
    requireStore(target, environmentsInUse(opts.sourceProject));
    console.log(attachedFiles(opts, opts.sourceProject, database).text);
    const door = loadFrontDoor(opts, target);
    const record = readRecord(opts);
    const oldDoor = findPreviousDoor(opts, record, door);

    const absentSources = missingSources(target, services);
    if (absentSources.length)
      throw new Error(
        `Missing on this host, but the services mount them: ${listed(absentSources)}`,
      );
    const images = [
      ...services.map((service) => target.services[service].image),
      ...Object.values(door?.services ?? {}).map(({ image }) => image),
    ].filter(Boolean);
    const absent = [...new Set(images)].filter((image) => !imageExists(image));
    if (absent.length) throw new Error(`Images missing on this host: ${absent.join(", ")}`);

    const ahead = readAhead(opts);
    const plan = planCopy(opts, source, target, record, ahead);
    const { pairs, aside, computers } = plan;
    measure(opts, plan, ahead, opts.minFreeGb);
    console.log(describeAhead(ahead));
    const leaving = [...computers.map(({ id }) => id), ...(oldDoor ? [oldDoor.Id] : [])];
    const freed = checkAddresses(target, { stopping: opts.sourceProject, leaving });
    const off = Object.keys(target.services).filter((name) => !services.includes(name));
    console.log(`Services that will run: ${listed(services)}`);
    console.log(`Services that stay off: ${listed(off)}`);
    console.log(`Networks to free before the new ones exist: ${listed(freed)}`);
    if (oldDoor) console.log(`Front door to set aside, not removed: ${opts.previousDoor}`);
    console.log(`Volumes to copy: ${pairs.map((pair) => pair.source).join(", ")}`);
    if (aside.length)
      console.log(`Volumes to set aside first: ${aside.map((pair) => pair.target).join(", ")}`);
    console.log(`Bot computers to remove, files kept: ${computers.length}`);
    if (!door) console.log("Note: no front door was passed, so it was not checked.");
    console.log("Pre-flight checks passed.");
  },
});
