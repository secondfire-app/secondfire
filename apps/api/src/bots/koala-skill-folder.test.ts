import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAX_SKILL_FILE_BYTES, readSkillFolder } from "./koala-skill-folder.js";

const SKILL = `---
name: grafica-prova
description: Una competenza di prova con «virgolette» e un file accanto.
---

# Prova

Leggi \`esempi.md\`.
`;

describe("koala skill folder", () => {
  let root: string;
  let folder: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "koala-skill-folder-"));
    folder = join(root, "grafica-prova");
    await mkdir(join(folder, "riferimenti", "logo"), { recursive: true });
    await writeFile(join(folder, "SKILL.md"), SKILL);
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("reads SKILL.md and its text files by relative path, leaving hidden entries out", async () => {
    await writeFile(join(folder, "esempi.md"), "# Esempi\n");
    await writeFile(join(folder, "cattura.mjs"), "console.log(1);\n");
    await writeFile(join(folder, "riferimenti", "logo", "koala.svg"), "<svg/>\n");
    await writeFile(join(folder, ".DS_Store"), "x");
    await writeFile(join(folder, "riferimenti", "._koala.svg"), "x");

    const skill = await readSkillFolder(folder);

    expect(skill.name).toBe("grafica-prova");
    expect(skill.description).toBe("Una competenza di prova con «virgolette» e un file accanto.");
    expect(skill.content).toContain("Leggi `esempi.md`.");
    expect(skill.files).toEqual({
      "cattura.mjs": "console.log(1);\n",
      "esempi.md": "# Esempi\n",
      "riferimenti/logo/koala.svg": "<svg/>\n",
    });
    expect(skill.skipped).toEqual([".DS_Store", "riferimenti/._koala.svg"]);
  });

  it("refuses a folder without SKILL.md or with invalid frontmatter", async () => {
    await rm(join(folder, "SKILL.md"));
    await expect(readSkillFolder(folder)).rejects.toThrow("SKILL.md is missing");
    await writeFile(join(folder, "SKILL.md"), "# no frontmatter\n");
    await expect(readSkillFolder(folder)).rejects.toThrow("YAML frontmatter");
    await expect(readSkillFolder(join(root, "missing"))).rejects.toThrow("not a folder");
  });

  it("refuses links, binary or unsupported files and oversized text", async () => {
    await symlink("/etc/hosts", join(folder, "hosts.md"));
    await expect(readSkillFolder(folder)).rejects.toThrow("hosts.md is a link");
    await rm(join(folder, "hosts.md"));

    await writeFile(join(folder, "logo.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    await expect(readSkillFolder(folder)).rejects.toThrow("logo.png is not a supported text file");
    await rm(join(folder, "logo.png"));

    await writeFile(join(folder, "rotto.md"), Buffer.from([0xff, 0xfe, 0x00]));
    await expect(readSkillFolder(folder)).rejects.toThrow("rotto.md is not UTF-8 text");
    await rm(join(folder, "rotto.md"));

    await writeFile(join(folder, "grande.md"), "x".repeat(MAX_SKILL_FILE_BYTES + 1));
    await expect(readSkillFolder(folder)).rejects.toThrow("grande.md is larger than");
  });
});
