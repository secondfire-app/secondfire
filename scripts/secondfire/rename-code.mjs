// Stage 3a of the rename: moves the Secondfire packages, folders and files to the new name and
// renames the code symbols that only code reads. Run it from any branch with a clean worktree, then
// commit the staged result alone. A second run changes nothing.
//
// What lives in data, routes, environment variables, labels or agent computers keeps the old
// spelling here. Later stages change those names with an alias or a migration:
// - property names (object keys, members, type members, props), because they are stored, sent
//   over the wire or read by name. Names a module exports are the exception: namespace members,
//   `require()` and `import()` results, CommonJS exports and `vi.mock` factories follow the module;
// - string literals, which hold table and function names, settings, lock keys, audit actions,
//   memory labels, signal topics, storage keys, routes, headers and environment variable names.
//   Only module paths and repository paths inside strings follow the files;
// - names that tracked code never declares (globals, generated types) and names imported from
//   outside the repository;
// - Prisma migrations: the folder moves with its package, but each migration keeps its folder
//   name and content, because the database remembers both;
// - agent computers (`infra/sandboxes/computer/`, stage 3c) and Expo Router files, whose names
//   are app routes (stage 3b);
// - the approved publisher name, which never matches a code symbol.
// A folder named in pieces, such as `path.join("apps", "koala-pilot")`, is reported for a look by
// hand instead.
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gitRunner, MIGRATIONS, readText, updateBaseline } from "./rename-markers.mjs";

const posix = path.posix;

export const PACKAGES = new Map([
  ["@secondfire/koala-pilot-guide", "@secondfire/secondfire-guide"],
  ["@secondfire/koala-pilot", "@secondfire/secondfire"],
  ["@secondfire/koala-brand", "@secondfire/secondfire-brand"],
]);

/** Folders whose new name is not the plain word swap. */
const FOLDERS = new Map([
  ["packages/koala-pilot", "packages/secondfire"],
  ["apps/koala-pilot", "apps/secondfire"],
]);

/** Never moved. */
const KEEP_PATHS = [/^infra\/sandboxes\/computer\//, /^apps\/mobile\/app\//];

/** Never edited. The rename scripts and the ratchet name the old spelling on purpose. */
const KEEP_CONTENT = [
  /^infra\/sandboxes\/computer\//,
  MIGRATIONS,
  /^scripts\/secondfire\/rename-(?:markers|code)\.mjs$/,
  /^scripts\/checks\/secondfire-rename-(?:markers|code|ratchet)\.test\.mjs$/,
  /^scripts\/checks\/secondfire-rename-ratchet\.(?:mjs|baseline\.json)$/,
];

/** Bare words stay in prose: there they name the old product, not a symbol. */
const PROSE_WORDS = new Set(["koala", "Koala", "KOALA"]);

const OLD = /koala/i;
const CODE = /\.[cm]?[jt]sx?$/;
const TOKEN = /[\w@.$~+*/-]*koala[\w@.$~+*/-]*/gi;
const MODULE_CALLS = new Set([
  "require",
  "require.resolve",
  "import.meta.resolve",
  "vi.mock",
  "vi.doMock",
  "vi.unmock",
  "vi.doUnmock",
  "vi.importActual",
  "vi.importMock",
]);
const MOCK_CALLS = new Set(["vi.mock", "vi.doMock"]);
const EXTENSIONS = [".ts", ".tsx", ".d.ts", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json"];

export function renameWord(word) {
  return word
    .replaceAll("koala", "secondfire")
    .replaceAll("Koala", "Secondfire")
    .replaceAll("KOALA", "SECONDFIRE");
}

export function movedPath(file) {
  if (KEEP_PATHS.some((pattern) => pattern.test(file))) return file;
  let next = file;
  for (const [from, to] of FOLDERS) {
    if (next === from || next.startsWith(`${from}/`)) next = to + next.slice(from.length);
  }
  const parts = next.split("/");
  const migrations = parts.indexOf("migrations");
  return parts
    .map((part, index) => (migrations !== -1 && index > migrations ? part : renameWord(part)))
    .join("/");
}

function movedDir(dir) {
  return dir === "." ? dir : movedPath(`${dir}/`).slice(0, -1);
}

function editable(file) {
  return !KEEP_CONTENT.some((pattern) => pattern.test(file));
}

function stem(name) {
  return name.replace(/(?:\.d)?\.[cm]?[jt]sx?$|\.[^./]+$/, "");
}

const SCRIPT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function loadTypeScript(root) {
  // TypeScript 7 has no compiler API. The website still pins version 6; the phone app follows upstream.
  const hosts = [root, SCRIPT_ROOT].flatMap((base) =>
    ["apps/mobile/package.json", "apps/www/package.json"].map((host) => path.join(base, host)),
  );
  for (const host of hosts) {
    let ts = null;
    try {
      ts = createRequire(host)("typescript");
    } catch {
      ts = null;
    }
    if (typeof ts?.createSourceFile === "function") return ts;
  }
  throw new Error("The TypeScript compiler API is missing. Run pnpm install, then run again.");
}

/** Repository facts every rewrite needs: tracked files, folders, exports and moved names. */
function indexRepo(files, readPackage) {
  const tracked = new Set(files);
  const dirs = new Set(["."]);
  for (const file of files) {
    for (let dir = posix.dirname(file); dir !== "." && !dirs.has(dir); dir = posix.dirname(dir)) {
      dirs.add(dir);
    }
  }
  const basenames = new Map();
  for (const file of files) {
    const from = posix.basename(file);
    const to = posix.basename(movedPath(file));
    if (from === to) continue;
    basenames.set(from, basenames.has(from) && basenames.get(from) !== to ? null : to);
  }
  const exportKeys = new Map();
  for (const file of files.filter((name) => posix.basename(name) === "package.json")) {
    const manifest = readPackage(file);
    if (!manifest?.name?.startsWith("@secondfire/") || typeof manifest.exports !== "object")
      continue;
    for (const key of Object.keys(manifest.exports ?? {})) {
      if (OLD.test(key))
        exportKeys.set(`${manifest.name}${key.slice(1)}`, renameWord(key).slice(1));
    }
  }
  const folders = new Set();
  for (const dir of dirs) {
    if (posix.basename(movedDir(dir)) !== posix.basename(dir)) folders.add(posix.basename(dir));
  }
  return { tracked, dirs, basenames, exportKeys, folders };
}

function mapPackage(spec, repo) {
  const match = /^(@secondfire\/[\w.-]+)(\/.*)?$/.exec(spec);
  if (!match) return spec;
  const [, name, sub = ""] = match;
  return (PACKAGES.get(name) ?? name) + (repo.exportKeys.get(name + sub) ?? sub);
}

/** Maps a repository path, existing or under an existing folder, to its new place. */
function mapRepoPath(target, repo) {
  const parts = target.split("/");
  for (let count = parts.length; count > 0; count -= 1) {
    const prefix = parts.slice(0, count).join("/");
    const moved = repo.tracked.has(prefix)
      ? movedPath(prefix)
      : repo.dirs.has(prefix)
        ? movedDir(prefix)
        : null;
    if (moved === null) continue;
    return moved === prefix ? null : [moved, ...parts.slice(count)].join("/");
  }
  return null;
}

/**
 * Renames the moved segments of a relative path and keeps its shape, so `../x`, `./x` and `x`
 * stay as written. Moves only rename segments, so depths never change. The last segment may
 * name a module without its extension, or with `.js` for a TypeScript file.
 */
function mapRelative(fileDir, relative, repo) {
  const segments = relative.split("/");
  let current = fileDir;
  const next = segments.map((segment, index) => {
    if (segment === "" || segment === ".") return segment;
    if (segment === "..") {
      current = posix.dirname(current);
      return segment;
    }
    const target = current === "." ? segment : `${current}/${segment}`;
    current = target;
    if (repo.tracked.has(target)) return posix.basename(movedPath(target));
    if (repo.dirs.has(target)) return posix.basename(movedDir(target));
    const hit = index === segments.length - 1 ? resolveModule(target, repo) : null;
    if (hit === null || hit.startsWith(`${target}/`)) return segment;
    const before = stem(posix.basename(hit));
    const after = stem(posix.basename(movedPath(hit)));
    return segment.startsWith(before) ? after + segment.slice(before.length) : segment;
  });
  return next.join("/");
}

/** Rewrites one path-like token, or returns null when it names nothing that moved. */
function mapToken(token, fileDir, repo) {
  const [, body, tail] = /^(.*?)([.,:;]*)$/.exec(token);
  if (body.startsWith("@secondfire/")) {
    const next = mapPackage(body, repo);
    return next === body ? null : next + tail;
  }
  if (
    (body.startsWith("./") || body.startsWith("../")) &&
    !posix.normalize(posix.join(fileDir, body)).startsWith("../")
  ) {
    const next = mapRelative(fileDir, body, repo);
    if (next !== body) return next + tail;
  }
  if (!body.includes("/")) {
    const next = repo.basenames.get(body);
    return next ? next + tail : null;
  }
  // A path relative to somewhere else, such as the packaged app, still ends in a repository path.
  for (let start = 0; start !== -1 && start < body.length; ) {
    const moved = mapRepoPath(body.slice(start).replace(/\/$/, ""), repo);
    if (moved !== null) {
      return body.slice(0, start) + moved + (body.endsWith("/") ? "/" : "") + tail;
    }
    const slash = body.indexOf("/", start);
    start = slash === -1 ? -1 : slash + 1;
  }
  return null;
}

function rewritePaths(text, fileDir, repo) {
  return text.replace(TOKEN, (token) => mapToken(token, fileDir, repo) ?? token);
}

function resolveModule(target, repo) {
  const candidates = [target, ...EXTENSIONS.map((extension) => target + extension)];
  if (/\.[cm]?js$/.test(target)) {
    const base = target.replace(/\.([cm]?)js$/, "");
    candidates.push(`${base}.ts`, `${base}.tsx`, `${base}.d.ts`, `${base}.mts`, `${base}.cts`);
  }
  if (target.endsWith(".jsx")) candidates.push(target.replace(/\.jsx$/, ".tsx"));
  candidates.push(...EXTENSIONS.map((extension) => `${target}/index${extension}`));
  return candidates.find((candidate) => repo.tracked.has(candidate)) ?? null;
}

function mapSpecifier(file, spec, repo) {
  if (spec.startsWith("@secondfire/")) return mapPackage(spec, repo);
  if (!spec.startsWith("./") && !spec.startsWith("../")) return spec;
  const fileDir = posix.dirname(file);
  if (posix.normalize(posix.join(fileDir, spec)).startsWith("../")) return spec;
  return mapRelative(fileDir, spec, repo);
}

function calleeName(ts, expression) {
  if (expression.kind === ts.SyntaxKind.ImportKeyword) return "import";
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isMetaProperty(expression)) return "import.meta";
  if (ts.isPropertyAccessExpression(expression)) {
    const left = calleeName(ts, expression.expression);
    return left && `${left}.${expression.name.text}`;
  }
  return null;
}

function unwrap(ts, node) {
  let current = node;
  while (
    current &&
    (ts.isParenthesizedExpression(current) ||
      ts.isAwaitExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isTypeAssertionExpression(current) ||
      ts.isNonNullExpression(current))
  ) {
    current = current.expression;
  }
  return current;
}

function isModuleCall(ts, node) {
  const call = unwrap(ts, node);
  if (!call || !ts.isCallExpression(call)) return false;
  const name = calleeName(ts, call.expression);
  return name === "import" || name === "require";
}

function isExternal(spec) {
  return !spec.startsWith(".") && !spec.startsWith("@secondfire/");
}

function scriptKind(ts, file) {
  if (file.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (file.endsWith(".jsx")) return ts.ScriptKind.JSX;
  return /\.[cm]?js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
}

/** Reads one code file: where each old name sits, and which strings hold module paths. */
function analyze(ts, file, text) {
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    scriptKind(ts, file),
  );
  const namespaces = new Set();
  const external = new Set();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
      continue;
    }
    const clause = statement.importClause;
    const bindings = clause?.namedBindings;
    const names = [clause?.name, bindings?.name, ...(bindings?.elements ?? []).map((e) => e.name)];
    for (const name of names.filter(Boolean)) {
      if (isExternal(statement.moduleSpecifier.text)) external.add(name.text);
      else if (bindings && ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
    }
  }

  const exportsModule = (expression) => {
    const inner = unwrap(ts, expression);
    if (ts.isIdentifier(inner)) return namespaces.has(inner.text) || inner.text === "exports";
    if (calleeName(ts, inner) === "module.exports") return true;
    return isModuleCall(ts, inner);
  };
  const exportsObject = (literal) => {
    let node = literal.parent;
    if (
      ts.isBinaryExpression(node) &&
      node.right === literal &&
      calleeName(ts, node.left) === "module.exports"
    ) {
      return true;
    }
    while (node && (ts.isParenthesizedExpression(node) || ts.isReturnStatement(node))) {
      node = node.parent;
      if (node && ts.isBlock(node)) node = node.parent;
    }
    return Boolean(
      node &&
        (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) &&
        ts.isCallExpression(node.parent) &&
        node.parent.arguments[1] === node &&
        MOCK_CALLS.has(calleeName(ts, node.parent.expression)),
    );
  };
  const fromModule = (pattern) => {
    const owner = pattern.parent;
    if (ts.isVariableDeclaration(owner)) return isModuleCall(ts, owner.initializer);
    if (!ts.isParameter(owner)) return false;
    const call = owner.parent.parent;
    return (
      ts.isCallExpression(call) &&
      ts.isPropertyAccessExpression(call.expression) &&
      call.expression.name.text === "then" &&
      isModuleCall(ts, call.expression.expression)
    );
  };
  const declares = (node) => {
    const parent = node.parent;
    const declaration =
      ts.isVariableDeclaration(parent) ||
      ts.isFunctionDeclaration(parent) ||
      ts.isFunctionExpression(parent) ||
      ts.isClassDeclaration(parent) ||
      ts.isClassExpression(parent) ||
      ts.isInterfaceDeclaration(parent) ||
      ts.isTypeAliasDeclaration(parent) ||
      ts.isEnumDeclaration(parent) ||
      ts.isModuleDeclaration(parent) ||
      ts.isParameter(parent) ||
      ts.isTypeParameterDeclaration(parent) ||
      ts.isBindingElement(parent) ||
      ts.isImportSpecifier(parent) ||
      ts.isImportClause(parent) ||
      ts.isNamespaceImport(parent);
    return declaration && parent.name === node;
  };

  // name: a binding. key: a property that keeps its name. shorthand: `{ name }`, whose key stays.
  // export: a property that names a module export, so it follows the module.
  const roleOf = (node) => {
    const parent = node.parent;
    if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
      return exportsModule(parent.expression) ? "export" : "key";
    }
    if (external.has(node.text)) return "external";
    if (ts.isQualifiedName(parent) && parent.right === node) {
      let left = parent.left;
      while (ts.isQualifiedName(left)) left = left.left;
      return namespaces.has(left.text) ? "name" : "key";
    }
    if (ts.isShorthandPropertyAssignment(parent) && parent.name === node) {
      return exportsObject(parent.parent) ? "export" : "shorthand";
    }
    if (ts.isBindingElement(parent) && ts.isObjectBindingPattern(parent.parent)) {
      const exported = fromModule(parent.parent);
      if (parent.propertyName === node) return exported ? "export" : "key";
      if (!parent.propertyName) return exported ? "export" : "shorthand";
      return "name";
    }
    const named =
      ts.isPropertyAssignment(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent);
    if (named && parent.name === node) {
      return ts.isObjectLiteralExpression(parent.parent) && exportsObject(parent.parent)
        ? "export"
        : "key";
    }
    const member =
      ts.isPropertySignature(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isMethodSignature(parent) ||
      ts.isEnumMember(parent) ||
      ts.isJsxAttribute(parent);
    if (!member || parent.name !== node) return "name";
    // The type written on a `require()` result describes the module's exports.
    const cast = parent.parent.parent;
    const typed =
      ts.isTypeLiteralNode(parent.parent) &&
      cast &&
      (ts.isAsExpression(cast) || ts.isSatisfiesExpression(cast)) &&
      cast.type === parent.parent &&
      isModuleCall(ts, cast.expression);
    return typed ? "export" : "key";
  };

  const isSpecifier = (node) => {
    const parent = node.parent;
    if (
      (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) &&
      parent.moduleSpecifier === node
    ) {
      return true;
    }
    if (ts.isExternalModuleReference(parent) || ts.isModuleDeclaration(parent)) return true;
    if (ts.isLiteralTypeNode(parent) && ts.isImportTypeNode(parent.parent)) return true;
    if (ts.isCallExpression(parent) && parent.arguments[0] === node) {
      const name = calleeName(ts, parent.expression);
      return name === "import" || MODULE_CALLS.has(name);
    }
    return false;
  };
  const isSpiedName = (node) =>
    ts.isCallExpression(node.parent) &&
    node.parent.arguments[1] === node &&
    calleeName(ts, node.parent.expression) === "vi.spyOn";

  const names = [];
  const literals = [];
  const declared = new Set();
  const jsxText = [];
  const visit = (node) => {
    if (ts.isIdentifier(node) && OLD.test(node.text)) {
      const start = node.getStart(source);
      names.push({ start, end: node.end, word: node.text, role: roleOf(node) });
      if (declares(node) && !external.has(node.text)) declared.add(node.text);
    } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const start = node.getStart(source) + 1;
      const raw = text.slice(start, node.end - 1);
      if (isSpecifier(node)) literals.push({ start, end: node.end - 1, spec: node.text });
      else if (isSpiedName(node) && OLD.test(raw)) {
        names.push({ start, end: node.end - 1, word: raw, role: "export" });
      } else if (OLD.test(raw)) literals.push({ start, end: node.end - 1 });
    } else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      const start = node.getStart(source);
      if (OLD.test(text.slice(start, node.end))) literals.push({ start, end: node.end });
    } else if (ts.isJsxText(node)) {
      jsxText.push([node.pos, node.end]);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);

  const comments = new Map();
  const collect = (node) => {
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) {
      return;
    }
    for (const range of [
      ...(ts.getLeadingCommentRanges(text, node.pos) ?? []),
      ...(ts.getTrailingCommentRanges(text, node.end) ?? []),
    ]) {
      comments.set(range.pos, range.end);
    }
    for (const child of node.getChildren(source)) collect(child);
  };
  collect(source);
  const inJsx = (pos) => jsxText.some(([from, to]) => pos >= from && pos < to);
  const ranges = [...comments].filter(([pos]) => !inJsx(pos)).sort(([a], [b]) => a - b);
  const commentRanges = ranges
    .filter(([pos], index) => index === 0 || pos >= ranges[index - 1][1])
    .map(([start, end]) => ({ start, end }));

  return { names, literals, declared, comments: commentRanges };
}

function wordPattern(words) {
  if (!words.size) return null;
  const sorted = [...words].sort((a, b) => b.length - a.length);
  const alternatives = sorted.map((word) => word.replaceAll("$", "\\$"));
  return new RegExp(`(?<![\\w$])(?:${alternatives.join("|")})(?![\\w$])`, "g");
}

function applyEdits(text, edits) {
  let next = text;
  for (const { start, end, value } of edits.sort((a, b) => b.start - a.start)) {
    next = next.slice(0, start) + value + next.slice(end);
  }
  return next;
}

function rewriteCode(file, text, facts, words, repo) {
  const fileDir = posix.dirname(file);
  const edits = [];
  for (const { start, end, word, role } of facts.names) {
    if (!words.renamed.has(word) || role === "key" || role === "external") continue;
    const next = renameWord(word);
    edits.push({ start, end, value: role === "shorthand" ? `${word}: ${next}` : next });
  }
  for (const { start, end, spec } of facts.literals) {
    const raw = text.slice(start, end);
    const value =
      spec === undefined ? rewritePaths(raw, fileDir, repo) : mapSpecifier(file, spec, repo);
    if (spec === undefined ? value !== raw : value !== spec) edits.push({ start, end, value });
  }
  for (const { start, end } of facts.comments) {
    const raw = text.slice(start, end);
    let value = rewritePaths(raw, fileDir, repo);
    if (words.prose) value = value.replace(words.prose, renameWord);
    if (value !== raw) edits.push({ start, end, value });
  }
  return applyEdits(text, edits);
}

function rewriteOther(file, text, words, repo) {
  let next = text;
  if (posix.basename(file) === "package.json") {
    const name = /"name"\s*:\s*"([^"]+)"/.exec(text)?.[1];
    next = next.replace(/"(\.\/[^"]*)"(\s*:)/g, (whole, key, colon) => {
      const fresh = name && repo.exportKeys.get(name + key.slice(1));
      return fresh ? `".${fresh}"${colon}` : whole;
    });
  }
  if (posix.basename(file) === "pnpm-lock.yaml") {
    // Lockfile links are relative to the importer they belong to.
    let importer = ".";
    next = next
      .split("\n")
      .map((line) => {
        const header = /^ {2}(\S[^:]*):$/.exec(line);
        if (header) importer = header[1];
        return line.replace(/(link:)(\.\.?\/[^\s'"]*)/g, (whole, prefix, link) => {
          const mapped = mapToken(link, importer, repo);
          return mapped ? prefix + mapped : whole;
        });
      })
      .join("\n");
  }
  next = rewritePaths(next, posix.dirname(file), repo);
  if (file.endsWith(".md") && words.prose) next = next.replace(words.prose, renameWord);
  return next;
}

export async function renameCode(cwd = process.cwd()) {
  const root = gitRunner(cwd)(["rev-parse", "--show-toplevel"]).trim();
  const git = gitRunner(root);
  if (git(["status", "--porcelain", "--untracked-files=no"]).trim()) {
    throw new Error(
      "Commit or set aside tracked changes first, so the result can be reviewed alone.",
    );
  }
  const ts = loadTypeScript(root);
  const files = git(["ls-files", "-z"]).split("\0").filter(Boolean);
  const texts = new Map();
  const read = (file) => {
    if (!texts.has(file)) texts.set(file, readText(path.join(root, file)));
    return texts.get(file);
  };
  const repo = indexRepo(files, (file) => {
    try {
      return JSON.parse(read(file) ?? "null");
    } catch {
      return null;
    }
  });

  const moves = files.map((file) => [file, movedPath(file)]).filter(([from, to]) => from !== to);
  for (const [from, to] of moves) {
    if (repo.tracked.has(to)) {
      throw new Error(`Both ${from} and ${to} exist. Keep one, then run again.`);
    }
  }

  const code = new Map();
  const other = [];
  const declared = new Set();
  for (const file of files) {
    if (!editable(file)) continue;
    const text = read(file);
    if (text === null || !OLD.test(text)) continue;
    if (!CODE.test(file)) {
      other.push(file);
      continue;
    }
    const facts = analyze(ts, file, text);
    code.set(file, facts);
    for (const word of facts.declared) declared.add(word);
  }
  const renamed = new Set([...declared].filter((word) => renameWord(word) !== word));
  const kept = new Set();
  for (const facts of code.values()) {
    for (const { word, role } of facts.names) {
      if (!renamed.has(word) || role === "key" || role === "external" || role === "shorthand") {
        kept.add(word);
      }
    }
  }
  const prose = new Set([...renamed].filter((word) => !kept.has(word) && !PROSE_WORDS.has(word)));
  const words = { renamed, prose: wordPattern(prose) };

  // `path.join("apps", "koala-pilot")` names a folder in pieces, which no rule can follow.
  const hints = [];
  for (const [file, facts] of code) {
    const text = read(file);
    for (const { start, end, spec } of facts.literals) {
      if (spec === undefined && repo.folders.has(text.slice(start, end))) {
        hints.push(`${movedPath(file)}:${text.slice(0, start).split("\n").length}`);
      }
    }
  }

  const writes = new Map();
  for (const [file, facts] of code) {
    const text = read(file);
    const next = rewriteCode(file, text, facts, words, repo);
    if (next !== text) writes.set(movedPath(file), next);
  }
  for (const file of other) {
    const text = read(file);
    const next = rewriteOther(file, text, words, repo);
    if (next !== text) writes.set(movedPath(file), next);
  }

  for (const [from, to] of moves) {
    mkdirSync(path.dirname(path.join(root, to)), { recursive: true });
    git(["mv", "--", from, to]);
  }
  for (const [file, text] of writes) writeFileSync(path.join(root, file), text);
  const touched = new Set([...moves.map(([, to]) => to), ...writes.keys()]);
  if (await updateBaseline(root, moves)) {
    touched.add("scripts/checks/secondfire-rename-ratchet.baseline.json");
  }
  if (touched.size) {
    git(["add", "--pathspec-from-file=-", "--pathspec-file-nul"], [...touched].join("\0"));
  }
  return { moved: moves.length, changed: touched.size, symbols: renamed.size, hints };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { moved, changed, symbols, hints } = await renameCode();
    console.log(
      changed
        ? `Moved ${moved} files, staged ${changed} files and renamed ${symbols} symbols. Review with git diff --cached, then commit.`
        : "Nothing to rename.",
    );
    if (hints.length) {
      console.log(
        ["These strings may name a moved folder in pieces. Check them by hand:", ...hints].join(
          "\n  ",
        ),
      );
    }
  } catch (error) {
    console.error(`Rename failed.\n${error.message}`);
    process.exitCode = 1;
  }
}
