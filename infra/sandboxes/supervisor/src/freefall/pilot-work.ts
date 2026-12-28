import { AsyncLocalStorage } from "node:async_hooks";
import { requestDeadline, withAbort } from "@secondfire/core";
import type Docker from "dockerode";

/** How long one Docker call of Pilot work waits for an answer. */
export const CHECK_ANSWER_MS = 8_000;
export const STOPPED = "This computer was turned off by Stop.";
/** The supervisor's answer to a Pilot run's request on a start that ended. */
export const PILOT_COMPUTER_STOPPED = "pilot_computer_stopped";
/** On Pilot's own computer: the bot's computer and the start of it that it belongs to. */
export const PILOT_COMPUTER_LABEL = "secondfire.pilot";
/** Whose it is, on a Docker host that several installations share. */
export const PILOT_OWNER_LABEL = "secondfire.pilotOwner";
/** On the network of Pilot's own computer, which goes by this key. No bot has such an id. */
export const pilotNetworkLabels = (key: string, owner: string) =>
  /^pilot-[0-9a-f]{24}$/.test(key)
    ? { [PILOT_COMPUTER_LABEL]: key, [PILOT_OWNER_LABEL]: owner }
    : undefined;
/** How long a Docker read under the bot's lock waits, so one that never answers frees it. */
const DOCKER_READ_MS = 15_000;

/**
 * Reads, inside the computer, what tells this start from every other start of the same
 * container: the kernel's boot and the moment PID 1 began. It is "$b:$f".
 */
const START_IDENTITY =
  "read -r b </proc/sys/kernel/random/boot_id; IFS= read -r s </proc/1/stat; " +
  // biome-ignore lint/suspicious/noTemplateCurlyInString: a shell expansion, run inside the computer.
  's=${s##*) }; set -f; n=0; for f in $s; do n=$((n+1)); [ "$n" -eq 20 ] && break; done';
/**
 * Runs a command only on the start named by $0, read inside the computer right before. A
 * command Docker launches late, on a later start, refuses with status 125 and does nothing;
 * one that began on the named start ends with it, as every process in it does.
 */
export const START_GUARD = `${START_IDENTITY}; [ "$b:$f" = "$0" ] || { echo "${STOPPED}" >&2; exit 125; }; exec "$@"`;

/**
 * Ends a computer's start from inside it: its first process shuts down as Docker's stop would
 * ask, and whatever ignores that is killed after a short grace.
 */
export const TURN_OFF = 'trap "" TERM; kill -TERM 1; sleep 2; kill -KILL -1';

/** Each computer's latest start, by Docker's start time, and what tells it apart inside. */
const identities = new Map<string, { boot: string; identity: Promise<string> }>();

/** For each computer start Pilot requests run on, the signal that ends them, keyed "id boot". */
const requests = new Map<string, AbortController>();
/** The Pilot request some work belongs to, through every callback it starts. */
export const pilotRequest = new AsyncLocalStorage<{
  id: string;
  boot: string;
  signal: AbortSignal;
}>();

export async function inspect(container: Docker.Container, signal: AbortSignal) {
  try {
    return await withAbort(container.inspect(), signal);
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode === 404) return undefined;
    throw error;
  }
}

export const runs = (info: Docker.ContainerInspectInfo | undefined, boot: string) =>
  Boolean(info?.State.Running && info.State.StartedAt === boot);

/**
 * The signal of a Pilot request on a computer's start. Each start has its own: a request on
 * one start, however late, never ends the requests of another.
 */
export function pilotRequestSignal(id: string, boot: string): AbortSignal {
  const key = `${id} ${boot}`;
  const ended = requests.get(key) ?? new AbortController();
  requests.set(key, ended);
  return ended.signal;
}

/** Once a start ended, or is being turned off: its requests end, and their streams close. */
export function endPilotRequests(id: string, boot: string) {
  const key = `${id} ${boot}`;
  requests.get(key)?.abort();
  requests.delete(key);
}

/** Calls `end` once the current Pilot request's start ended. Returns the unsubscribe. */
export function onPilotEnd(end: () => void) {
  const signal = pilotRequest.getStore()?.signal;
  if (!signal) return () => {};
  if (signal.aborted) {
    end();
    return () => {};
  }
  signal.addEventListener("abort", end, { once: true });
  return () => signal.removeEventListener("abort", end);
}

/**
 * A Pilot command's output stream: once its start ended it closes, and the work that waits
 * for its reader stops waiting, even when nothing ever reads it.
 */
export function closeOnPilotEnd(
  output: ReadableStreamDefaultController<Uint8Array>,
  ...stopWaiting: Array<() => void>
) {
  return onPilotEnd(() => {
    for (const stop of stopWaiting) stop();
    output.error(new Error(STOPPED));
  });
}

type Launcher = { exec(options: Docker.ExecCreateOptions): Promise<Docker.Exec> };
type Output = NodeJS.ReadWriteStream & { destroy(): void };

async function readIdentity(container: Docker.Container, boot: string, signal: AbortSignal) {
  const exec = await withAbort(
    container.exec({
      Cmd: ["/bin/sh", "-c", `${START_IDENTITY}; printf '%s' "$b:$f"`],
      AttachStdout: true,
      Tty: true,
    }),
    signal,
  );
  const output = (await withAbort(exec.start({ Tty: true }), signal)) as Output;
  const read = new Promise<string>((resolve, reject) => {
    let text = "";
    output.on("data", (chunk: Buffer) => {
      text += chunk.toString();
    });
    output.on("end", () => resolve(text.trim()));
    output.on("error", reject);
  });
  const identity = await withAbort(read, signal).finally(() => output.destroy());
  // The start still runs afterwards, so the identity was read on it.
  if (!/^[\w-]+:\d+$/.test(identity) || !runs(await inspect(container, signal), boot)) {
    throw new Error(STOPPED);
  }
  return identity;
}

/** What tells a running start of the computer apart inside it, read once per start. */
export function startIdentity(container: Docker.Container, boot: string, signal: AbortSignal) {
  const known = identities.get(container.id);
  if (known?.boot === boot) return withAbort(known.identity, signal);
  const identity = readIdentity(container, boot, AbortSignal.timeout(CHECK_ANSWER_MS));
  identities.set(container.id, { boot, identity });
  identity.catch(() => {
    if (identities.get(container.id)?.identity === identity) identities.delete(container.id);
  });
  return withAbort(identity, signal);
}

/**
 * The container a command is launched in. A Pilot request's command runs behind the start
 * guard, so Docker launching it late, on a later start of the same container, does nothing.
 * Nothing waits for Docker here: every call has a time limit, and output that arrives after
 * its request gave up is closed. Once launched, the command ends with its start and its
 * output with the request, so a reader that never reads holds nothing.
 */
export function pilotContainer(container: Docker.Container): Launcher {
  const current = pilotRequest.getStore();
  if (!current) return container;
  const answer = <T>(call: Promise<T>) => withAbort(call, AbortSignal.timeout(CHECK_ANSWER_MS));
  return {
    exec: async (options) => {
      const identity = await startIdentity(
        container,
        current.boot,
        AbortSignal.timeout(CHECK_ANSWER_MS),
      );
      const exec = await answer(
        container.exec({
          ...options,
          Cmd: ["/bin/sh", "-c", START_GUARD, identity, ...(options.Cmd ?? [])],
        }),
      );
      const start = exec.start.bind(exec);
      const read = exec.inspect.bind(exec);
      exec.start = (async (startOptions: Docker.ExecStartOptions) => {
        const launched = start(startOptions) as Promise<Output>;
        const output = await answer(launched).catch((error: unknown) => {
          // Docker answered after this request gave up: nothing reads that output.
          void launched.then(
            (late) => late.destroy(),
            () => undefined,
          );
          throw error;
        });
        output.once(
          "close",
          onPilotEnd(() => output.destroy()),
        );
        return output;
      }) as Docker.Exec["start"];
      exec.inspect = (() => answer(read())) as Docker.Exec["inspect"];
      return exec;
    },
  };
}

/** A Docker read with a time limit: under the bot's lock, one that never answers frees it. */
export async function dockerRead<T>(read: Promise<T>) {
  const deadline = requestDeadline(DOCKER_READ_MS, "Docker did not answer in time.");
  try {
    return await withAbort(read, deadline.signal);
  } finally {
    deadline.dispose();
  }
}

/**
 * The setup of a computer start a Pilot run resumes on runs behind the start guard, so it
 * never reaches a later start. Refused there, the run gets the same answer as for a start
 * that ended.
 */
export async function pilotSetup(
  pilot: { boot?: string },
  container: Docker.Container,
  setup: () => Promise<void>,
) {
  const { boot } = pilot;
  if (!boot) return setup();
  const { id } = container;
  await pilotRequest
    .run({ id, boot, signal: pilotRequestSignal(id, boot) }, setup)
    .catch(async (error: unknown) => {
      if (runs(await inspect(container, AbortSignal.timeout(CHECK_ANSWER_MS)), boot)) throw error;
      throw new Error(PILOT_COMPUTER_STOPPED);
    });
}
