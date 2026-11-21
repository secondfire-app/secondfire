// Koala fork, competenze grafiche (21/11/2026): reads one skill folder (SKILL.md plus its text
// files) the way an operator hands it over, for koala-import-skills. Nothing in the folder is run:
// files are read as UTF-8 text and stored beside SKILL.md, where skill_read returns them.
import { lstat, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { MAX_SKILL_FILES, MAX_SKILL_FILES_BYTES } from "@rakazo/adapters";
import { resolveSkillContent } from "./agent-skills.js";

/** Same bound as one fetched plugin file. */
export const MAX_SKILL_FILE_BYTES = 100_000;

/** Text the agent can read and copy to its computer: notes, scripts, vector images. */
const TEXT_FILE = /\.(md|mdx|txt|json|ya?ml|csv|svg|html|css|js|mjs|cjs|ts|py|sh)$/i;

export type SkillFolder = {
  name: string;
  description: string;
  content: string;
  /** Relative path (with "/") to text, sorted by path. */
  files: Record<string, string>;
  /** Hidden entries left out, such as .DS_Store or macOS ._ files. */
  skipped: string[];
};

export class SkillFolderError extends Error {
  constructor(folder: string, problem: string) {
    super(`${folder}: ${problem}`);
    this.name = "SkillFolderError";
  }
}

const utf8 = new TextDecoder("utf-8", { fatal: true });

function decodeText(bytes: Uint8Array): string | null {
  try {
    const text = utf8.decode(bytes);
    return text.includes("\u0000") ? null : text;
  } catch {
    return null;
  }
}

type Entry = { path: string; absolute: string };

/** Every regular file under the folder; links are refused, hidden entries are skipped. */
async function listFiles(folder: string): Promise<{ entries: Entry[]; skipped: string[] }> {
  const entries: Entry[] = [];
  const skipped: string[] = [];
  const walk = async (relative: string): Promise<void> => {
    const names = (await readdir(join(folder, relative))).sort();
    for (const name of names) {
      const path = relative ? `${relative}/${name}` : name;
      if (name.startsWith(".")) {
        skipped.push(path);
        continue;
      }
      const absolute = join(folder, path);
      const info = await lstat(absolute);
      if (info.isSymbolicLink()) throw new SkillFolderError(folder, `${path} is a link`);
      if (info.isDirectory()) await walk(path);
      else if (info.isFile()) entries.push({ path, absolute });
      else throw new SkillFolderError(folder, `${path} is not a regular file`);
    }
  };
  await walk("");
  return { entries, skipped };
}

async function readEntry(folder: string, entry: Entry): Promise<string> {
  if (!TEXT_FILE.test(entry.path))
    throw new SkillFolderError(folder, `${entry.path} is not a supported text file`);
  const bytes = await readFile(entry.absolute);
  if (bytes.byteLength > MAX_SKILL_FILE_BYTES)
    throw new SkillFolderError(
      folder,
      `${entry.path} is larger than ${MAX_SKILL_FILE_BYTES} bytes`,
    );
  const text = decodeText(bytes);
  if (text === null) throw new SkillFolderError(folder, `${entry.path} is not UTF-8 text`);
  return text;
}

export async function readSkillFolder(folder: string): Promise<SkillFolder> {
  const info = await lstat(folder).catch(() => null);
  if (!info?.isDirectory()) throw new SkillFolderError(folder, "not a folder");
  const { entries, skipped } = await listFiles(folder);
  const document = entries.find((entry) => entry.path === "SKILL.md");
  if (!document) throw new SkillFolderError(folder, "SKILL.md is missing");
  const others = entries.filter((entry) => entry !== document);
  if (others.length > MAX_SKILL_FILES)
    throw new SkillFolderError(folder, `more than ${MAX_SKILL_FILES} files beside SKILL.md`);
  const files: Record<string, string> = {};
  let bytes = 0;
  for (const entry of others) {
    const text = await readEntry(folder, entry);
    bytes += Buffer.byteLength(text, "utf8");
    if (bytes > MAX_SKILL_FILES_BYTES)
      throw new SkillFolderError(
        folder,
        `files beside SKILL.md exceed ${MAX_SKILL_FILES_BYTES} bytes`,
      );
    files[entry.path] = text;
  }
  let resolved: ReturnType<typeof resolveSkillContent>;
  try {
    resolved = resolveSkillContent({ content: await readEntry(folder, document) });
  } catch (error) {
    throw new SkillFolderError(folder, error instanceof Error ? error.message : String(error));
  }
  return { ...resolved, files, skipped };
}
