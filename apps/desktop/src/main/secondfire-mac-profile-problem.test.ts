import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CATALOGS } from "./locale-catalogs.js";
import { profileMigrationItalian } from "./locales/secondfire-profile-migration.js";
import type { DirectoryCopyOptions } from "./secondfire-mac-profile-migration.js";
import {
  forgetPendingMigration,
  LEGACY_APP_NAME,
  migrateLegacyMacProfile,
} from "./secondfire-mac-profile-migration.js";
import type { ProfileAnswer } from "./secondfire-mac-profile-problem.js";
import { profileProblem, settleProfileProblem } from "./secondfire-mac-profile-problem.js";

describe("a previous Mac profile that could not be copied", () => {
  let home: string;
  let appData: string;
  let diskFull: boolean;
  const legacyFile = () => path.join(appData, LEGACY_APP_NAME, "setup.json");
  const currentFile = () => path.join(appData, "Secondfire", "setup.json");

  beforeEach(() => {
    home = mkdtempSync(path.join(tmpdir(), "secondfire-profile-problem-"));
    appData = path.join(home, "Library", "Application Support");
    mkdirSync(path.dirname(legacyFile()), { recursive: true });
    writeFileSync(legacyFile(), "previous");
    diskFull = true;
  });
  afterEach(() => rmSync(home, { recursive: true, force: true }));

  const migrate = (options: DirectoryCopyOptions = {}) =>
    migrateLegacyMacProfile(appData, home, null, {
      ...options,
      ...(diskFull
        ? {
            copyDir: () => {
              throw new Error("ENOSPC");
            },
          }
        : {}),
    });
  const settle = (answer: () => ProfileAnswer) => {
    const asked: Array<[string, boolean]> = [];
    const done = settleProfileProblem(profileProblem(migrate()), {
      ask: async (problem, canContinue) => {
        asked.push([problem, canContinue]);
        return answer();
      },
      migrate,
      startAfresh: () => forgetPendingMigration(appData),
    });
    return { asked, done };
  };

  it("is reported, and copied once there is room", async () => {
    let answers = 0;
    const { asked, done } = settle(() => {
      answers += 1;
      if (answers === 2) diskFull = false;
      return "retry";
    });
    expect(await done).toBe(true);
    expect(asked).toEqual([
      ["failed", true],
      ["failed", true],
    ]);
    expect(readFileSync(currentFile(), "utf8")).toBe("previous");
    expect(readFileSync(legacyFile(), "utf8")).toBe("previous");
  });

  it("never replaces what the person set up after going on without it", async () => {
    // An earlier launch found the previous app open and left its mark.
    mkdirSync(path.dirname(currentFile()), { recursive: true });
    writeFileSync(path.join(appData, "Secondfire", ".profile-migration-pending"), "1\n");
    expect(await settle(() => "continue").done).toBe(true);
    expect(readFileSync(legacyFile(), "utf8")).toBe("previous");

    mkdirSync(path.dirname(currentFile()), { recursive: true });
    writeFileSync(currentFile(), "set up afresh");
    diskFull = false;
    expect(profileProblem(migrate())).toBeUndefined();
    expect(readFileSync(currentFile(), "utf8")).toBe("set up afresh");
  });

  it("leaves the previous profile alone when the person quits", async () => {
    expect(await settle(() => "quit").done).toBe(false);
    expect(readFileSync(legacyFile(), "utf8")).toBe("previous");
    expect(existsSync(currentFile())).toBe(false);
  });

  it("speaks Italian", () => {
    for (const [english, italian] of Object.entries(profileMigrationItalian))
      expect(CATALOGS.it[english]).toBe(italian);
  });
});
