import { spawnSync } from "node:child_process";

const mapPath = "docs/koala/MAPPA.md";
const upstreamPath = "docs/koala/ORIGINALE";
const marker =
  /^\s*(?:\/\/|#|--|<!--|\/\*|\{\/\*)\s*KOALA:\s*([^\s*<>}]+)(?:\s*(?:\*\/\}|\*\/|-->)\s*)?$/;
const diffOptions = ["--no-renames", "--no-color", "--no-ext-diff", "--no-textconv"];
const trailingMarker = /\S[ \t]+\/\/\s*KOALA:\s*([a-z0-9]+(?:-[a-z0-9]+)*)$/;
const markerDistance = 3;

function git(args, allowed = [0]) {
  const result = spawnSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (!allowed.includes(result.status)) {
    throw new Error(
      `Git non ha completato «git ${args[0]}»: ${result.error ?? result.stderr.trim()}`,
    );
  }
  return result.stdout;
}

function readMap(markdown) {
  const features = new Set();
  const owned = new Set();
  const exceptions = new Map();
  let section = "";
  for (const line of markdown.split("\n")) {
    if (line.startsWith("#")) section = line.trim();
    const feature = /^## `([a-z0-9]+(?:-[a-z0-9]+)*)` /.exec(line)?.[1];
    if (feature) {
      if (features.has(feature)) throw new Error(`Funzione ripetuta nella mappa: ${feature}.`);
      features.add(feature);
    }
    if (section === "### File Koala") {
      const path = /^- `([^`]+)`\s*$/.exec(line)?.[1];
      if (path) owned.add(path.replace(/\/$/, ""));
    }
    if (section === "## Eccezioni") {
      const entry = /^\|\s+`([^`]+)`\s+\|\s+`([^`]+)`\s+\|\s+(.+?)\s+\|$/.exec(line);
      if (entry) {
        const [, path, id] = entry;
        if (exceptions.has(path)) throw new Error(`Eccezione ripetuta nella mappa: ${path}.`);
        exceptions.set(path, id);
      }
    }
  }
  if (features.size === 0) throw new Error("La mappa non contiene identificativi di funzione.");
  return { features, owned, exceptions };
}

function tree(ref) {
  return new Set(
    git(["ls-tree", "-r", "-t", "--name-only", "-z", ref]).split("\0").filter(Boolean),
  );
}

function readMarkers(features, errors) {
  const byPath = new Map();
  const output = git(["grep", "-I", "-n", "-z", "-F", "KOALA:", "HEAD", "--"], [0, 1]);
  // Con -z il nome può contenere spazi, tab o ritorni a capo.
  for (const [, path, line, content] of output.matchAll(/HEAD:([^\0]+)\0(\d+)\0([^\n]*)\n/g)) {
    const text = content.trimEnd();
    const id = (marker.exec(text) ?? trailingMarker.exec(text))?.[1];
    if (!id) continue;
    if (!features.has(id)) errors.push(`${path}:${line}: funzione KOALA sconosciuta «${id}».`);
    if (!byPath.has(path)) byPath.set(path, []);
    byPath.get(path).push({ line: Number(line), id });
  }
  return byPath;
}

function countPatch(path, patch, marks, exception, totals, errors) {
  let lineNumber = 0;
  let insideHunk = false;
  let hunkMarks = [];
  for (const line of patch.split("\n")) {
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunk) {
      const size = Number(hunk[2] ?? 1);
      const start = Number(hunk[1]);
      lineNumber = size === 0 ? start + 1 : start;
      hunkMarks = marks.filter((mark) => mark.line >= start && mark.line < start + size);
      if (!exception && hunkMarks.length === 0) {
        // Per una cancellazione Git indica la riga precedente al punto rimosso.
        const end = size === 0 ? lineNumber : start + size - 1;
        hunkMarks = marks.filter(
          (mark) => mark.line >= start - markerDistance && mark.line <= end + markerDistance,
        );
        if (hunkMarks.length === 0) {
          errors.push(
            `${path}:${lineNumber}: blocco dell’originale cambiato senza segno KOALA entro ${markerDistance} righe.`,
          );
        }
      }
      insideHunk = true;
      continue;
    }
    if (!insideHunk || (line[0] !== "+" && line[0] !== "-")) continue;
    const added = line[0] === "+";
    const position = lineNumber;
    if (added) lineNumber++;
    if (marker.test(line.slice(1).trimEnd())) continue;
    const id =
      exception ?? hunkMarks.findLast((mark) => mark.line <= position)?.id ?? hunkMarks[0]?.id;
    const counts = totals.get(id);
    if (counts) counts[added ? "added" : "removed"]++;
  }
}

function main() {
  const upstream = git(["show", `HEAD:${upstreamPath}`]).trim();
  if (!/^[0-9a-f]{7,64}$/.test(upstream)) {
    throw new Error(`${upstreamPath} deve contenere solo il commit dell’originale.`);
  }
  if (!git(["rev-parse", "--verify", "--quiet", `${upstream}^{commit}`], [0, 1])) {
    throw new Error(
      `Commit dell’originale «${upstream}» assente. Recupera la cronologia Git prima del controllo.`,
    );
  }
  const { features, owned, exceptions } = readMap(git(["show", `HEAD:${mapPath}`]));
  const upstreamTree = tree(upstream);
  const headTree = tree("HEAD");
  const errors = [];
  for (const path of owned) {
    if (!headTree.has(path)) errors.push(`File o cartella Koala assente in HEAD: ${path}.`);
    if (upstreamTree.has(path))
      errors.push(`La mappa elenca come Koala un percorso dell’originale: ${path}.`);
  }
  for (const [path, id] of exceptions) {
    if (!features.has(id)) errors.push(`${path}: eccezione con funzione sconosciuta «${id}».`);
  }

  const marks = readMarkers(features, errors);
  const diffArgs = [...diffOptions, upstream, "HEAD", "--"];
  const paths = git(["diff", "--name-only", "-z", ...diffArgs])
    .split("\0")
    .filter(Boolean);
  const originalPaths = paths.filter((path) => upstreamTree.has(path));
  for (const path of originalPaths) {
    if (!marks.has(path) && !exceptions.has(path)) {
      errors.push(
        `${path}: file dell’originale cambiato senza segno KOALA né eccezione nella mappa.`,
      );
    }
  }
  if (errors.length) throw new Error(errors.join("\n"));

  const totals = new Map([...features].map((id) => [id, { added: 0, removed: 0 }]));
  const patches = git(["diff", "--unified=0", "--inter-hunk-context=0", ...diffArgs])
    .split(/^diff --git /m)
    .slice(1);
  if (patches.length !== paths.length)
    throw new Error("Non è stato possibile leggere tutti i diff Git.");
  for (const [index, path] of paths.entries()) {
    if (upstreamTree.has(path))
      countPatch(path, patches[index], marks.get(path) ?? [], exceptions.get(path), totals, errors);
  }
  if (errors.length) throw new Error(errors.join("\n"));
  let added = 0;
  let removed = 0;
  let markerCount = 0;
  let exceptionCount = 0;
  for (const path of originalPaths) {
    markerCount += marks.get(path)?.length ?? 0;
    if (exceptions.has(path)) exceptionCount++;
  }
  for (const [id, counts] of totals) {
    console.log(`  ${id}  +${counts.added} / −${counts.removed}`);
    added += counts.added;
    removed += counts.removed;
  }
  console.log(`Righe Koala nei file dell’originale  +${added} / −${removed}`);
  console.log(
    `Controllo riuscito. ${originalPaths.length} file dell’originale cambiati, ${markerCount} segni, ${exceptionCount} eccezioni.`,
  );
}

try {
  main();
} catch (error) {
  console.error(`Controllo della mappa Koala fallito.\n${error.message}`);
  process.exitCode = 1;
}
