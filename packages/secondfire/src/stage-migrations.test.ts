import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { stageSecondfireMigrations } from "./stage-migrations.js";

const roots: string[] = [];

function createWorkspace() {
  const root = mkdtempSync(path.join(tmpdir(), "secondfire-migrations-test-"));
  roots.push(root);
  const dbDir = path.join(root, "packages", "db");
  const baseMigrations = path.join(dbDir, "prisma", "migrations");
  const secondfireMigrations = path.join(root, "packages", "secondfire", "migrations");
  mkdirSync(path.join(baseMigrations, "20260101000000_base"), { recursive: true });
  writeFileSync(path.join(baseMigrations, "20260101000000_base", "migration.sql"), "SELECT 1;\n");
  return { dbDir, baseMigrations, secondfireMigrations };
}

afterEach(() => {
  while (roots.length) {
    rmSync(roots.pop()!, { recursive: true, force: true });
  }
});

describe("stageSecondfireMigrations", () => {
  it("finds the migrations of the secondfire package in this repository", () => {
    const repoDb = path.resolve(import.meta.dirname, "../../db");
    const staged = stageSecondfireMigrations(repoDb);
    expect(staged).toBeDefined();
    const ours = readdirSync(path.resolve(repoDb, "../secondfire/migrations"));
    expect(readdirSync(staged!.migrationsDir)).toEqual(expect.arrayContaining(ours));
    staged!.cleanup();
  });

  it("returns undefined when no sibling secondfire migrations directory exists", () => {
    const { dbDir } = createWorkspace();
    expect(stageSecondfireMigrations(dbDir)).toBeUndefined();
  });

  it("merges missing secondfire migrations into a temporary directory and cleans up", () => {
    const { dbDir, secondfireMigrations } = createWorkspace();
    mkdirSync(path.join(secondfireMigrations, "20270130180000_secondfire_bot_computer_defaults"), {
      recursive: true,
    });
    writeFileSync(
      path.join(
        secondfireMigrations,
        "20270130180000_secondfire_bot_computer_defaults",
        "migration.sql",
      ),
      "SELECT 2;\n",
    );

    const staged = stageSecondfireMigrations(dbDir);
    expect(staged).toBeDefined();
    expect(readdirSync(staged!.migrationsDir).sort()).toEqual([
      "20260101000000_base",
      "20270130180000_secondfire_bot_computer_defaults",
    ]);

    staged!.cleanup();
    expect(existsSync(staged!.migrationsDir)).toBe(false);
  });

  it("lets secondfire win when a migration name exists in both directories with different SQL", () => {
    const { dbDir, baseMigrations, secondfireMigrations } = createWorkspace();
    mkdirSync(path.join(baseMigrations, "20270130180000_shared"), { recursive: true });
    writeFileSync(
      path.join(baseMigrations, "20270130180000_shared", "migration.sql"),
      "SELECT 'base';\n",
    );
    mkdirSync(path.join(secondfireMigrations, "20270130180000_shared"), { recursive: true });
    writeFileSync(
      path.join(secondfireMigrations, "20270130180000_shared", "migration.sql"),
      "SELECT 'secondfire';\n",
    );

    const staged = stageSecondfireMigrations(dbDir);
    expect(staged).toBeDefined();
    expect(
      readFileSync(
        path.join(staged!.migrationsDir, "20270130180000_shared", "migration.sql"),
        "utf8",
      ),
    ).toBe("SELECT 'secondfire';\n");
    staged!.cleanup();
  });

  it("returns undefined when all secondfire migrations are already identical in prisma/migrations", () => {
    const { dbDir, baseMigrations, secondfireMigrations } = createWorkspace();
    for (const dir of [baseMigrations, secondfireMigrations]) {
      mkdirSync(path.join(dir, "20270130180000_secondfire_bot_computer_defaults"), {
        recursive: true,
      });
      writeFileSync(
        path.join(dir, "20270130180000_secondfire_bot_computer_defaults", "migration.sql"),
        "SELECT 2;\n",
      );
    }

    expect(stageSecondfireMigrations(dbDir)).toBeUndefined();
  });
});
