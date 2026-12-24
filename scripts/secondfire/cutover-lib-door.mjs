// The front door and the fixed network addresses, shared by the scripts of the cutover.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { BlockList } from "node:net";
import path from "node:path";
import {
  containers,
  docker,
  lines,
  listed,
  loadStack,
  PROJECT_LABEL,
  runDocker,
} from "./cutover-lib.mjs";

/** The Compose project of the new front door. It is a project of its own. */
export function readFrontDoor(opts) {
  if (!opts.frontDoorFiles.length) return undefined;
  // It reads the environment file, but not the project name in it.
  const { project } = loadStack(opts.frontDoorFiles);
  return loadStack(opts.frontDoorFiles, opts.envFile, project);
}

/**
 * Checks the new front door against the project it serves. On another network, with an unknown
 * name, or with an empty folder for the public site, it would show nothing.
 */
export function loadFrontDoor(opts, stack) {
  const door = readFrontDoor(opts);
  if (!door) return undefined;
  const edge = `${stack.project}_edge`;
  if (!Object.values(door.networks).some(({ name }) => name === edge))
    throw new Error(
      `The front door in ${opts.frontDoorFiles[0]} does not join the network ${edge}. Use the file that matches project ${stack.project}.`,
    );
  const known = Object.entries(stack.services).flatMap(([service, { networks }]) =>
    Object.entries(networks ?? {}).flatMap(([key, settings]) =>
      stack.networks[key]?.name === edge ? [service, ...(settings?.aliases ?? [])] : [],
    ),
  );
  const mounts = Object.values(door.services).flatMap(({ volumes = [] }) => volumes);
  for (const { type, source } of mounts) {
    if (type !== "bind") continue;
    const found = statSync(source, { throwIfNoEntry: false });
    if (!found || (found.isDirectory() && !readdirSync(source).length))
      throw new Error(
        `The front door needs ${source}, which is missing or empty. For the public site, set SECONDFIRE_SITE_DIR in ${opts.envFile}.`,
      );
    if (path.basename(source) !== "Caddyfile") continue;
    for (const [, host] of readFileSync(source, "utf8").matchAll(
      /^\s*reverse_proxy ([\w-]+):\d+/gm,
    ))
      if (!known.includes(host))
        throw new Error(
          `The front door sends visitors to "${host}", but no service on ${edge} answers to that name. Add docker-compose.stack-caddy.yml to the Compose files.`,
        );
  }
  return door;
}

// The front door in use before the cutover was started by hand, so Compose can neither stop it
// nor make it again. No script removes it: it is set aside under another name, which frees its
// name and its network, and later put back as it was.

function inspectContainer(name) {
  const result = docker(["container", "inspect", name]);
  if (result.status === 0) return JSON.parse(result.stdout)[0];
  if (/no such container/i.test(result.stderr)) return undefined;
  throw new Error(`Cannot inspect container ${name}: ${result.stderr.trim()}`);
}

const nameOf = (info) => info.Name.replace(/^\//, "");
const networksOf = (info) => info.NetworkSettings.Networks ?? {};

/** Networks of the project in use before the cutover. */
const previousNetworks = (opts) =>
  lines(
    runDocker([
      ...["network", "ls", "--filter", `label=${PROJECT_LABEL}=${opts.sourceProject}`],
      ...["--format", "{{.Name}}"],
    ]),
  );

/** The container of the previous front door, under its own name or set aside. */
export function findPreviousDoor(opts, record, door) {
  const newName = Object.values(door?.services ?? {}).find(
    (service) => service.container_name,
  )?.container_name;
  if (!opts.previousDoor) {
    const name = record?.door?.name ?? newName;
    const taken = name && inspectContainer(name);
    if (record?.door || (taken && taken.Config.Labels?.[PROJECT_LABEL] !== door.project))
      throw new Error(
        `Container ${name} is the front door in use before the cutover. Pass --previous-door ${name}.`,
      );
    return undefined;
  }
  if (record?.door && record.door.name !== opts.previousDoor)
    throw new Error(
      `The front door in use before the cutover is ${record.door.name}, not ${opts.previousDoor}.`,
    );
  const info =
    (record?.door && inspectContainer(record.door.id)) ?? inspectContainer(opts.previousDoor);
  if (!info) throw new Error(`The previous front door ${opts.previousDoor} does not exist.`);
  // Compose takes a container with its label for its own, and would replace it.
  const project = info.Config.Labels?.[PROJECT_LABEL];
  if (project)
    throw new Error(
      `Container ${opts.previousDoor} belongs to the Compose project "${project}", so it is not the front door that was started by hand.`,
    );
  // A wrong name must never stop the container of something else on this host.
  const serves = previousNetworks(opts).some((name) => networksOf(info)[name]);
  if (!record?.door && !serves && opts.previousDoor !== newName)
    throw new Error(
      `Container ${opts.previousDoor} is on no network of "${opts.sourceProject}", so it is not its front door.`,
    );
  return info;
}

/** What it takes to put it back: its name, and how it joined the networks of the project. */
export function describeDoor(opts, record, info) {
  const own = previousNetworks(opts);
  const joined = Object.entries(networksOf(info))
    .filter(([name]) => own.includes(name))
    .map(([name, { Aliases, IPAMConfig }]) => ({
      name,
      aliases: Aliases ?? [],
      ip: IPAMConfig?.IPv4Address || undefined,
    }));
  // An interrupted run may already have left some of them.
  const left = (record?.door?.networks ?? []).filter(
    ({ name }) => !joined.some((network) => network.name === name),
  );
  return { id: info.Id, name: opts.previousDoor, networks: [...joined, ...left] };
}

export function setDoorAside(opts, { id, name, networks }) {
  runDocker(["stop", id]);
  const info = inspectContainer(id);
  for (const network of networks)
    if (networksOf(info)[network.name]) runDocker(["network", "disconnect", network.name, id]);
  const aside = `${name}-before-${opts.targetProject}`;
  if (nameOf(info) !== aside) runDocker(["rename", id, aside]);
  console.log(`The previous front door is stopped and set aside as ${aside}.`);
}

/** Puts it back, stopped: it has the real port, so starting it opens the site. */
export function putDoorBack({ id, name, networks }) {
  const info = inspectContainer(id);
  for (const network of networks) {
    if (networksOf(info)[network.name]) continue;
    runDocker([
      ...["network", "connect", ...network.aliases.flatMap((alias) => ["--alias", alias])],
      ...[...(network.ip ? ["--ip", network.ip] : []), network.name, id],
    ]);
  }
  if (nameOf(info) !== name) runDocker(["rename", id, name]);
  console.log(`The previous front door is back as ${name}, still stopped.`);
}

/** Refuses a front door that a rollback did not finish putting back: it would reach nothing. */
export function requireDoorBack(record, info) {
  const lost = (record.door?.networks ?? []).filter(({ name }) => !networksOf(info)[name]);
  if (!record.door || nameOf(info) !== record.door.name || lost.length)
    throw new Error(
      "The previous front door is not back in its place. Repeat cutover-rollback.mjs --mode before-reopen --apply.",
    );
}

export function startPreviousDoor(info) {
  runDocker(["start", info.Id]);
  if (!inspectContainer(info.Id)?.State.Running)
    throw new Error(`The front door stopped at once. Read "docker logs ${nameOf(info)}".`);
}

// Fixed addresses

function overlap(left, right) {
  const [a, b] = [left, right].map((subnet) => {
    const [address, bits] = subnet.split("/");
    const family = address.includes(":") ? "ipv6" : "ipv4";
    const block = new BlockList();
    block.addSubnet(address, Number(bits), family);
    return { address, family, block };
  });
  if (a.family !== b.family) return false;
  return a.block.check(b.address, b.family) || b.block.check(a.address, a.family);
}

/**
 * Docker refuses a network whose addresses another one holds. The networks of the project that is
 * about to stop go away with it, unless a container that stays is still on them. Returns the
 * networks that will be freed, and stops on every other clash.
 */
export function checkAddresses(stack, { stopping, leaving = [] } = {}) {
  const wanted = Object.values(stack.networks).flatMap(({ name, ipam }) =>
    (ipam?.config ?? []).flatMap(({ subnet }) => (subnet ? [{ name, subnet }] : [])),
  );
  if (!wanted.length) return [];
  const ids = lines(runDocker(["network", "ls", "-q", "--no-trunc"]));
  const freed = [];
  for (const { Name, Labels, IPAM } of JSON.parse(runDocker(["network", "inspect", ...ids]))) {
    const subnets = (IPAM?.Config ?? []).flatMap(({ Subnet }) => (Subnet ? [Subnet] : []));
    const clash = wanted.find(
      ({ name, subnet }) => name !== Name && subnets.some((held) => overlap(subnet, held)),
    );
    if (!clash) continue;
    const goes = Boolean(stopping) && Labels?.[PROJECT_LABEL] === stopping;
    // A stopped container counts: without its network it could not start again.
    const stay = containers([`network=${Name}`], true).filter(
      ({ id, project }) => !leaving.includes(id) && !(goes && project === stopping),
    );
    if (!goes || stay.length)
      throw new Error(
        `Network ${Name} holds the addresses ${clash.subnet} that ${clash.name} needs. Containers that stay on it: ${listed(stay.map(({ name }) => name))}. Free it first.`,
      );
    freed.push(Name);
  }
  return freed;
}
