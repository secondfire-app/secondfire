/**
 * Which official Freefall the worker starts, and how the nightly update changes it. The image
 * carries one release. A newer one is prepared and tried in a folder of its own (release.py),
 * which never changes after that, and `state.json` names the one that new sessions start.
 */
import { readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

const Name = z.string().regex(/^\d+\.\d+\.\d+-[a-f0-9]{12}$/);
const State = z.object({
  current: Name.nullable(),
  previous: Name.nullable(),
  /** The followed record as it was at a rollback: the nightly leaves it alone until it changes. */
  held: z.string().nullable(),
});
type State = z.infer<typeof State>;
const IMAGE: State = { current: null, previous: null, held: null };
const RECORD = /^v(\d+\.\d+\.\d+)(?: ([a-f0-9]{40}) ([a-f0-9]{64}))?$/;

export type Followed = { version: string; revision: string; digest: string };

export function readEngineState(root: string): State {
  try {
    return State.parse(JSON.parse(readFileSync(join(root, "state.json"), "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return IMAGE;
    throw error;
  }
}

function writeEngineState(root: string, state: State) {
  const next = join(root, "state.json.next");
  writeFileSync(next, `${JSON.stringify(state)}\n`, { mode: 0o644 });
  renameSync(next, join(root, "state.json"));
}

function newer(version: string, than: string) {
  return version.localeCompare(than, "en", { numeric: true }) > 0;
}

const versionIn = (worker: string) => readFileSync(join(worker, "VERSION"), "utf8").trim();

/**
 * The folder of the release a new session starts, or undefined for the one of the image. A
 * session keeps the folder it started with. Anything unreadable, or no newer than the image after
 * an upgrade of Secondfire, means the image.
 */
export function activeEngine(worker: string, root = process.env.SECONDFIRE_FREEFALL_ENGINES) {
  if (!root) return;
  try {
    const { current } = readEngineState(root);
    if (current && newer(current.split("-")[0]!, versionIn(worker)))
      return join(root, "releases", current);
  } catch {
    return;
  }
}

type EngineUpdate = {
  root: string;
  worker: string;
  /** The followed release: `vX.Y.Z`, then its revision and the SHA-256 of its source. */
  record: string;
  /** Prepares and tries a release, and answers with its name. It throws when anything fails. */
  prepare(release: Followed): Promise<string>;
  /** Runs the change while no Pilot job is open and none can begin; answers how many are open. */
  whileIdle(change: () => void): Promise<number>;
};

type EngineOutcome =
  | "current"
  | "image_newer"
  | "held"
  | "waiting"
  | "activated"
  | "rolled_back"
  | "nothing_to_return_to";

async function change(update: Pick<EngineUpdate, "whileIdle">, apply: () => void) {
  return !(await update.whileIdle(apply));
}

/** The nightly step: bring new sessions to the followed release, only once it passed its trial. */
export async function updateEngine(update: EngineUpdate): Promise<EngineOutcome> {
  const { root, worker } = update;
  const record = update.record.trim();
  const match = RECORD.exec(record);
  if (!match) throw new Error("The followed release is not written as expected.");
  const version = match[1]!;
  const [revision, digest] = [match[2], match[3]];
  const state = readEngineState(root);
  if (state.held === record) return "held";
  const image = versionIn(worker);
  if (version === image) {
    if (!state.current) return "current";
    const done = await change(update, () =>
      writeEngineState(root, { current: null, previous: state.current, held: null }),
    );
    return done ? "activated" : "waiting";
  }
  if (!newer(version, image)) return "image_newer";
  if (!revision || !digest)
    throw new Error(`No revision and SHA-256 are recorded for Freefall ${version}.`);
  if (state.current === `${version}-${digest.slice(0, 12)}`) return "current";
  const name = Name.parse(await update.prepare({ version, revision, digest }));
  const done = await change(update, () => {
    writeEngineState(root, { current: name, previous: state.current, held: null });
    const keep = [name, state.current];
    for (const old of readdirSync(join(root, "releases")))
      if (Name.safeParse(old).success && !keep.includes(old))
        rmSync(join(root, "releases", old), { recursive: true, force: true });
  });
  return done ? "activated" : "waiting";
}

/** Back to the release before, and hold the followed one until the record changes. */
export async function rollbackEngine(
  update: Pick<EngineUpdate, "root" | "record" | "whileIdle">,
): Promise<EngineOutcome> {
  const { root } = update;
  const { current, previous } = readEngineState(root);
  if (!current && !previous) return "nothing_to_return_to";
  const done = await change(update, () =>
    writeEngineState(root, {
      current: previous,
      previous: current,
      held: update.record.trim(),
    }),
  );
  return done ? "rolled_back" : "waiting";
}
