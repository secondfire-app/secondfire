import type { PilotFile } from "@secondfire/core";
import {
  deadlineSignal,
  PILOT_FILE_MAX,
  PILOT_FILES_FOLDER,
  PILOT_FILES_MAX,
} from "@secondfire/core";
import type Docker from "dockerode";
import { docker } from "../context.js";
import { runFileHelper } from "../exec.js";
import { resolveContainerWorkspacePath } from "../secondfire-workspace-home.js";
import { workspaceTarget } from "../supervisor-logic.js";
import {
  CHECK_ANSWER_MS,
  inspect,
  PILOT_COMPUTER_LABEL,
  pilotRequest,
  pilotRequestSignal,
  runs,
} from "./pilot-work.js";

/** For all the files of a job together: its computer goes off after them. */
const PASS_MS = 25_000;

/** One plain file of its own, never what a link leads to, and never one that grew past the limit. */
const READ = `
import base64, os, stat, sys
name, most = sys.argv[1], int(sys.argv[2])
at = os.open(os.path.join(os.environ["HOME"], "Downloads"), os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
with os.fdopen(os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=at), "rb") as file:
    about = os.fstat(file.fileno())
    data = file.read(most + 1) if stat.S_ISREG(about.st_mode) and about.st_nlink == 1 else None
if data is None or len(data) > most:
    sys.exit(1)
sys.stdout.write(base64.b64encode(data).decode())
`;
/**
 * A new file beside those that are there, in a folder of its own that is no link. It gets its name only once all of
 * it is there, and never in place of another. It says that name.
 */
const WRITE = `
import contextlib, json, os, secrets, sys, time
downloads, inside, name = sys.argv[1:4]
OPEN = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
with contextlib.suppress(FileExistsError):
    os.mkdir(downloads, 0o755)
above = os.open(downloads, OPEN)
with contextlib.suppress(FileExistsError):
    os.mkdir(inside, 0o755, dir_fd=above)
at = os.open(inside, OPEN, dir_fd=above)
PART = ".arriving-"
for old in os.listdir(at):
    with contextlib.suppress(OSError):
        if old.startswith(PART) and time.time() - os.stat(old, dir_fd=at, follow_symlinks=False).st_mtime > 600:
            os.unlink(old, dir_fd=at)
part = PART + secrets.token_hex(8)
try:
    with os.fdopen(os.open(part, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=at), "wb") as out:
        size = 0
        while piece := sys.stdin.buffer.read(1 << 20):
            size += out.write(piece)
    if size != int(sys.argv[4]):
        sys.exit(1)
    stem, ext = os.path.splitext(name)
    for number in range(1000):
        chosen = f"{stem} ({number}){ext}" if number else name
        with contextlib.suppress(FileExistsError):
            os.link(part, chosen, src_dir_fd=at, dst_dir_fd=at, follow_symlinks=False)
            print(json.dumps(chosen))
            break
    else:
        sys.exit(1)
finally:
    with contextlib.suppress(OSError):
        os.unlink(part, dir_fd=at)
`;
/** A name and nothing else: no way into another folder, and nothing hidden. */
const plain = (name: string) => !/[/\\\0]/.test(name) && !name.startsWith(".");

async function run(
  container: Docker.Container,
  script: string,
  args: string[],
  signal: AbortSignal,
  options: { fileInput?: Buffer; maxOutputBytes: number },
) {
  const { code, stdout } = await runFileHelper(container, script, args, signal, options);
  if (code !== 0) throw new Error("The file was not passed");
  return stdout.trim();
}

/**
 * The files a job downloaded, from its own computer to a folder in the Downloads of the bot's, one at a time. They reach
 * only the start of the bot's computer that the job belongs to. Whatever goes wrong with one says
 * nothing of how the job ended.
 */
export async function passPilotFiles(id: string, files: PilotFile[]): Promise<PilotFile[]> {
  const pilot = docker.getContainer(id);
  let beside = "";
  let boot = "";
  try {
    const info = await inspect(pilot, AbortSignal.timeout(CHECK_ANSWER_MS));
    [beside = "", boot = ""] = info?.Config.Labels[PILOT_COMPUTER_LABEL]?.split(" ") ?? [];
  } catch {
    // Nobody knows which computer they are for: none is passed.
  }
  if (!beside || !boot) return files.map(({ name, why }) => ({ name, why: why ?? "failed" }));
  const signal = deadlineSignal(PASS_MS, pilotRequestSignal(beside, boot));
  const bot = docker.getContainer(beside);
  const pass = async ({ name, why }: PilotFile): Promise<PilotFile> => {
    if (why || !plain(name)) return { name, why: why ?? "failed" };
    try {
      const content = await run(pilot, READ, [name, `${PILOT_FILE_MAX}`], signal, {
        maxOutputBytes: 2 * PILOT_FILE_MAX,
      });
      return await pilotRequest.run({ id: beside, boot, signal }, async () => {
        if (!runs(await inspect(bot, signal), boot)) throw new Error("The bot's computer is off");
        const folder = workspaceTarget(await resolveContainerWorkspacePath(bot, "Downloads"));
        const fileInput = Buffer.from(content, "base64");
        const args = [folder, PILOT_FILES_FOLDER, name, `${fileInput.length}`];
        const written = await run(bot, WRITE, args, signal, {
          fileInput,
          maxOutputBytes: 64 * 1024,
        });
        return { name: JSON.parse(written) as string };
      });
    } catch {
      return { name, why: "failed" };
    }
  };
  const passed: PilotFile[] = [];
  let count = 0;
  for (const { name, why } of files) {
    // Whatever the computer of the job says of how many there are.
    if (!why) count += 1;
    passed.push(await pass({ name, why: why ?? (count > PILOT_FILES_MAX ? "many" : undefined) }));
  }
  return passed;
}
