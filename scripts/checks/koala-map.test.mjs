import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../koala/check-map.mjs", import.meta.url));

function fixture(t, original = "<p>prima</p>\n\nexport const testo = 1;\n") {
  const cwd = mkdtempSync(join(tmpdir(), "koala-map-"));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  function write(path, content) {
    const target = join(cwd, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  function commit() {
    git("add", ".");
    git(
      "-c",
      "user.name=Koala Test",
      "-c",
      "user.email=koala@example.test",
      "commit",
      "-qm",
      "test",
    );
  }
  git("init", "-q");
  write("originale con spazi.tsx", original);
  write("package.json", "{}\n");
  commit();
  const upstream = git("rev-parse", "HEAD");
  write("docs/koala/ORIGINALE", `${upstream}\n`);
  function map(own = "nostro/code.ts", exception = "voce") {
    write(
      "docs/koala/MAPPA.md",
      [
        "## `voce` — Voce",
        "### File Koala",
        `- \`${own}\``,
        "## `pagine` — Pagine",
        "## Eccezioni",
        `| \`package.json\`   | \`${exception}\`   | JSON senza commenti.   |`,
      ].join("\n"),
    );
  }
  map();
  write("nostro/code.ts", "export const example = true;\n");
  write("package.json", '{ "name": "koala" }\n');
  return {
    write,
    map,
    commit,
    check: () => spawnSync(process.execPath, [script], { cwd, encoding: "utf8" }),
  };
}

test("conta sostituzioni, aggiunte e cancellazioni, escludendo i segni", (t) => {
  const repo = fixture(t);
  repo.write("originale con spazi.tsx", "{/* KOALA: pagine */}\n<p>dopo</p>\n\n// KOALA: voce\n");
  repo.map("nostro/");
  repo.commit();
  repo.write("originale con spazi.tsx", "<p>non salvato</p>\n");
  const { status, stderr, stdout } = repo.check();
  assert.equal(status, 0, stderr);
  assert.match(stdout, /voce {2}\+1 \/ −2/);
  assert.match(stdout, /pagine {2}\+1 \/ −1/);
  assert.match(stdout, /Righe Koala nei file dell’originale {2}\+2 \/ −3/);
  assert.match(stdout, /2 file dell’originale cambiati, 2 segni, 1 eccezioni/);
});

test("rifiuta un file dell’originale cambiato che non ha segni", (t) => {
  const repo = fixture(t);
  repo.write("originale con spazi.tsx", "<p>dopo</p>\n");
  repo.commit();
  const { status, stderr } = repo.check();
  assert.equal(status, 1);
  assert.match(stderr, /originale con spazi\.tsx: file dell’originale cambiato senza segno KOALA/);
});

test("riconosce un commento a fine riga e conta la riga di codice", (t) => {
  const repo = fixture(t);
  repo.write(
    "originale con spazi.tsx",
    "<p>prima</p>\n\nexport const testo = 2; // KOALA: pagine\n",
  );
  repo.commit();
  const { status, stderr, stdout } = repo.check();
  assert.equal(status, 0, stderr);
  assert.match(stdout, /pagine {2}\+1 \/ −1/);
});

test("rifiuta un blocco lontano anche se un altro blocco del file ha un segno", (t) => {
  const original = [
    "export const uno = 1;",
    "export const due = 2;",
    "export const tre = 3;",
    "export const quattro = 4;",
    "export const cinque = 5;",
    "",
  ].join("\n");
  const repo = fixture(t, original);
  repo.write("originale con spazi.tsx", `// KOALA: voce\n${original}export const nuovo = 6;\n`);
  repo.commit();
  const { status, stderr } = repo.check();
  assert.equal(status, 1);
  assert.match(
    stderr,
    /originale con spazi\.tsx:7: blocco dell’originale cambiato senza segno KOALA/,
  );
});

test("accetta un segno vicino a un blocco di sole cancellazioni", (t) => {
  const before = "// KOALA: voce\nexport const uno = 1;\nexport const due = 2;\n";
  const after = "export const quattro = 4;\n";
  const repo = fixture(t, `${before}export const tre = 3;\n${after}`);
  repo.write("originale con spazi.tsx", before + after);
  repo.commit();
  const { status, stderr, stdout } = repo.check();
  assert.equal(status, 0, stderr);
  assert.match(stdout, /voce {2}\+1 \/ −2/);
});

test("rifiuta funzioni sconosciute nei segni e nelle eccezioni", (t) => {
  const repo = fixture(t);
  repo.write("originale con spazi.tsx", "// KOALA: sconosciuta\n<p>dopo</p>\n");
  repo.map("nostro/code.ts", "altra");
  repo.commit();
  const { status, stderr } = repo.check();
  assert.equal(status, 1);
  assert.match(stderr, /originale con spazi\.tsx:1: funzione KOALA sconosciuta «sconosciuta»/);
  assert.match(stderr, /package\.json: eccezione con funzione sconosciuta «altra»/);
});

test("rifiuta un percorso Koala assente dal commit", (t) => {
  const repo = fixture(t);
  repo.map("nostro/mancante.ts");
  repo.commit();
  repo.write("nostro/mancante.ts", "export {};\n");
  const { status, stderr } = repo.check();
  assert.equal(status, 1);
  assert.match(stderr, /File o cartella Koala assente in HEAD: nostro\/mancante\.ts/);
});

test("indica se manca il commit dell’originale", (t) => {
  const repo = fixture(t);
  repo.write("docs/koala/ORIGINALE", "ffffffffffffffffffffffffffffffffffffffff\n");
  repo.commit();
  const { status, stderr } = repo.check();
  assert.equal(status, 1);
  assert.match(stderr, /Recupera la cronologia Git prima del controllo/);
});
