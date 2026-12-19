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
import { stageKoalaMigrations } from "./koala-migrations.js";

const roots: string[] = [];

function createWorkspace() {
  const root = mkdtempSync(path.join(tmpdir(), "koala-migrations-test-"));
  roots.push(root);
  const dbDir = path.join(root, "packages", "db");
  const baseMigrations = path.join(dbDir, "prisma", "migrations");
  const koalaMigrations = path.join(root, "packages", "koala-pilot", "migrations");
  mkdirSync(path.join(baseMigrations, "20260101000000_base"), { recursive: true });
  writeFileSync(path.join(baseMigrations, "20260101000000_base", "migration.sql"), "SELECT 1;\n");
  return { dbDir, baseMigrations, koalaMigrations };
}

afterEach(() => {
  while (roots.length) {
    rmSync(roots.pop()!, { recursive: true, force: true });
  }
});

describe("stageKoalaMigrations", () => {
  it("returns undefined when no sibling koala-pilot migrations directory exists", () => {
    const { dbDir } = createWorkspace();
    expect(stageKoalaMigrations(dbDir)).toBeUndefined();
  });

  it("merges missing koala-pilot migrations into a temporary directory and cleans up", () => {
    const { dbDir, koalaMigrations } = createWorkspace();
    mkdirSync(path.join(koalaMigrations, "20270130180000_koala_bot_computer_defaults"), {
      recursive: true,
    });
    writeFileSync(
      path.join(koalaMigrations, "20270130180000_koala_bot_computer_defaults", "migration.sql"),
      "SELECT 2;\n",
    );

    const staged = stageKoalaMigrations(dbDir);
    expect(staged).toBeDefined();
    expect(readdirSync(staged!.migrationsDir).sort()).toEqual([
      "20260101000000_base",
      "20270130180000_koala_bot_computer_defaults",
    ]);

    staged!.cleanup();
    expect(existsSync(staged!.migrationsDir)).toBe(false);
  });

  it("lets koala-pilot win when a migration name exists in both directories with different SQL", () => {
    const { dbDir, baseMigrations, koalaMigrations } = createWorkspace();
    mkdirSync(path.join(baseMigrations, "20270130180000_shared"), { recursive: true });
    writeFileSync(
      path.join(baseMigrations, "20270130180000_shared", "migration.sql"),
      "SELECT 'base';\n",
    );
    mkdirSync(path.join(koalaMigrations, "20270130180000_shared"), { recursive: true });
    writeFileSync(
      path.join(koalaMigrations, "20270130180000_shared", "migration.sql"),
      "SELECT 'koala';\n",
    );

    const staged = stageKoalaMigrations(dbDir);
    expect(staged).toBeDefined();
    expect(
      readFileSync(path.join(staged!.migrationsDir, "20270130180000_shared", "migration.sql"), "utf8"),
    ).toBe("SELECT 'koala';\n");
    staged!.cleanup();
  });

  it("returns undefined when all koala-pilot migrations are already identical in prisma/migrations", () => {
    const { dbDir, baseMigrations, koalaMigrations } = createWorkspace();
    for (const dir of [baseMigrations, koalaMigrations]) {
      mkdirSync(path.join(dir, "20270130180000_koala_bot_computer_defaults"), { recursive: true });
      writeFileSync(
        path.join(dir, "20270130180000_koala_bot_computer_defaults", "migration.sql"),
        "SELECT 2;\n",
      );
    }

    expect(stageKoalaMigrations(dbDir)).toBeUndefined();
  });
});
