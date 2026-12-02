/**
 * Koala fork, altro spazio (21/11/2026): every RPC procedure of the app contract that takes an
 * identifier, with inputs built from its own schema. The sweep in
 * `koala-other-space.postgres.test.ts` sends each input twice, once with the identifiers of
 * another company's content and once with identifiers that never existed: the two answers must
 * be the same, so a person learns nothing about content outside their space.
 */
import { randomUUID } from "node:crypto";
import { appContract } from "@rakazo/contracts";

/** zod 4 keeps its definition under `_zod.def`; only the parts the generator reads. */
type Schema = {
  _zod: { def: Record<string, unknown> & { type: string } };
  safeParse: (value: unknown) => { success: boolean };
};

export type RpcProcedure = {
  path: string;
  input: Schema | undefined;
  /** Dotted input paths of fields that name a record, e.g. `botId`, `around.messageId`. */
  idFields: string[];
  streams: boolean;
};

/** A field whose value names a record: `id`, `botId`, `artifactIds`, `chatId`... */
export function isIdKey(key: string) {
  return /^(id|ids|[a-z][A-Za-z]*Ids?)$/.test(key) && key !== "idempotencyKey";
}

function defOf(schema: unknown) {
  return (schema as Schema | undefined)?._zod?.def;
}

function idPaths(schema: unknown, prefix: string[], depth = 0): string[] {
  const def = defOf(schema);
  if (!def || depth > 6) return [];
  switch (def.type) {
    case "object": {
      const shape = def.shape as Record<string, unknown>;
      return Object.entries(shape).flatMap(([key, value]) => [
        ...(isIdKey(key) ? [[...prefix, key].join(".")] : []),
        ...idPaths(value, [...prefix, key], depth + 1),
      ]);
    }
    case "optional":
    case "nullable":
    case "default":
    case "prefault":
    case "readonly":
    case "nonoptional":
    case "catch":
      return idPaths(def.innerType, prefix, depth);
    case "pipe":
      return idPaths(def.in, prefix, depth);
    case "intersection":
      return [...idPaths(def.left, prefix, depth), ...idPaths(def.right, prefix, depth)];
    case "union":
      return (def.options as unknown[]).flatMap((option) => idPaths(option, prefix, depth));
    case "array":
      return idPaths(def.element, [...prefix, "[]"], depth + 1);
    default:
      return [];
  }
}

/** Every procedure of the app contract, with the identifier fields of its input. */
export function rpcProcedures(): RpcProcedure[] {
  const out: RpcProcedure[] = [];
  const walk = (node: unknown, path: string[]) => {
    const meta = (node as { "~orpc"?: { inputSchema?: Schema; outputSchema?: unknown } })?.[
      "~orpc"
    ];
    if (meta) {
      out.push({
        path: path.join("/"),
        input: meta.inputSchema,
        idFields: [...new Set(idPaths(meta.inputSchema, []))],
        streams: isEventIterator(meta.outputSchema),
      });
      return;
    }
    if (node && typeof node === "object")
      for (const [key, value] of Object.entries(node)) walk(value, [...path, key]);
  };
  walk(appContract, []);
  return out;
}

function isEventIterator(schema: unknown) {
  // oRPC's `eventIterator(...)` output is its own standard schema, not a zod one.
  const standard = (schema as { "~standard"?: { vendor?: string } } | undefined)?.["~standard"];
  return standard?.vendor === "orpc" && !defOf(schema);
}

/** Whether an optional identifier field (by dotted path) is set in this input. */
type IdChoice = (path: string) => boolean;

/** Identifiers are placeholders here; the sweep replaces each one by its path. */
export const PLACEHOLDER_ID = "koala-placeholder-id";

const STRING_SAMPLES = [
  "invented",
  "x",
  "Inventato",
  "2026-11-21T10:00:00.000Z",
  "2026-11-21",
  "10:00",
  "invented@example.test",
  "https://example.test/invented",
  "Europe/Rome",
  "#3366ff",
  "/",
  "invented.md",
  "a".repeat(32),
  "0123456789",
  "0",
  "it",
  "en",
];

/** Builds inputs: required fields always, optional ones only when an identifier is chosen. */
function build(schema: unknown, path: string[], choose: IdChoice, key?: string): unknown[] {
  const def = defOf(schema);
  const self = schema as Schema;
  if (!def) return [undefined];
  const dotted = path.join(".");
  switch (def.type) {
    case "string": {
      if (key && isIdKey(key)) return [PLACEHOLDER_ID];
      const valid = STRING_SAMPLES.filter((sample) => self.safeParse(sample).success);
      return valid.length ? [valid[0]] : [];
    }
    case "number":
    case "int": {
      const valid = [1, 0, 10, 100, 1000, -1, 0.5].filter((n) => self.safeParse(n).success);
      return valid.length ? [valid[0]] : [];
    }
    case "boolean":
      return [false];
    case "bigint":
      return [1n];
    case "date":
      return [new Date("2026-11-21T10:00:00.000Z")];
    case "null":
      return [null];
    case "undefined":
    case "void":
      return [undefined];
    case "any":
    case "unknown":
      return [{}];
    case "literal":
      return [(def.values as unknown[])[0]];
    case "enum":
      return [Object.values(def.entries as Record<string, unknown>)[0]];
    case "optional":
    case "default":
    case "prefault": {
      const wanted = idPaths(def.innerType, path).some((p) => choose(p));
      const chosen = key !== undefined && isIdKey(key) && choose(dotted);
      return wanted || chosen ? build(def.innerType, path, choose, key) : [undefined];
    }
    case "nullable":
    case "readonly":
    case "nonoptional":
    case "catch":
      return build(def.innerType, path, choose, key);
    case "pipe":
      return build(def.in, path, choose, key);
    case "lazy":
      return build((def.getter as () => unknown)(), path, choose, key);
    case "array": {
      const items = build(def.element, [...path, "[]"], choose, key?.replace(/s$/, ""));
      const wanted = items.some((item) => item !== undefined);
      const candidates = wanted ? items.slice(0, 2).map((item) => [item]) : [];
      return [...candidates, []].filter((value) => self.safeParse(value).success).slice(0, 2);
    }
    case "tuple":
      return [
        (def.items as unknown[]).map(
          (item, index) => build(item, [...path, `${index}`], choose)[0],
        ),
      ];
    case "record":
      return [{}];
    case "union": {
      const options = (def.options as unknown[]).flatMap((option) =>
        build(option, path, choose, key),
      );
      return options.filter((value) => self.safeParse(value).success).slice(0, 4);
    }
    case "intersection": {
      const left = build(def.left, path, choose, key);
      const right = build(def.right, path, choose, key);
      return left.flatMap((l) => right.map((r) => ({ ...(l as object), ...(r as object) })));
    }
    case "object":
      return buildObject(def.shape as Record<string, unknown>, path, choose);
    default:
      return [];
  }
}

function buildObject(shape: Record<string, unknown>, path: string[], choose: IdChoice) {
  let variants: Record<string, unknown>[] = [{}];
  for (const [key, value] of Object.entries(shape)) {
    const options = build(value, [...path, key], choose, key);
    if (!options.length) return [];
    // One alternative per field at most doubles the variants; enough to reach each branch.
    variants = variants
      .flatMap((variant) =>
        options
          .slice(0, 2)
          .map((option) => (option === undefined ? variant : { ...variant, [key]: option })),
      )
      .slice(0, 8);
  }
  return variants;
}

/**
 * Inputs for one procedure that pass its schema. Each subset of its identifier fields is tried
 * (one, two, or all of them), so selectors such as «botId or groupId» each get a call.
 */
export function sampleInputs(procedure: RpcProcedure): unknown[] {
  if (!procedure.input) return [{}];
  const fields = procedure.idFields;
  const subsets: string[][] = [fields];
  for (const a of fields) subsets.push([a]);
  for (let i = 0; i < fields.length; i++)
    for (let j = i + 1; j < fields.length; j++) subsets.push([fields[i]!, fields[j]!]);
  if (!fields.length) subsets.push([]);
  const seen = new Set<string>();
  const out: unknown[] = [];
  for (const subset of subsets) {
    const pick: IdChoice = (path) => subset.includes(path.replace(/\.\[\]$/, ""));
    for (const value of build(procedure.input, [], pick)) {
      if (!procedure.input.safeParse(value).success) continue;
      const text = JSON.stringify(value ?? null);
      if (seen.has(text)) continue;
      seen.add(text);
      out.push(value);
    }
  }
  return out.slice(0, 12);
}

/** The identifier paths an input actually sets, in order. */
export function idPathsIn(value: unknown, prefix: string[] = []): string[] {
  if (Array.isArray(value)) return value.flatMap((item) => idPathsIn(item, [...prefix, "[]"]));
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, inner]) => [
    ...(isIdKey(key) ? [[...prefix, key].join(".")] : []),
    ...idPathsIn(inner, [...prefix, key]),
  ]);
}

/** The same input with every identifier at `paths` replaced by `next(path, old)`. */
export function replaceIds(
  value: unknown,
  replace: (path: string, old: string) => string,
  prefix: string[] = [],
): unknown {
  if (Array.isArray(value))
    return value.map((item) => replaceIds(item, replace, [...prefix, "[]"]));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => {
      const path = [...prefix, key];
      if (isIdKey(key) && typeof inner === "string") return [key, replace(path.join("."), inner)];
      if (isIdKey(key) && Array.isArray(inner))
        return [
          key,
          inner.map((item) =>
            typeof item === "string" ? replace(`${path.join(".")}.[]`, item) : item,
          ),
        ];
      return [key, replaceIds(inner, replace, path)];
    }),
  );
}

/** An identifier that never named anything, in the same shape as the original. */
export function ghostId() {
  return randomUUID();
}

/** The kind of record an identifier field names, when the field name alone is not enough. */
const FIELD_KINDS: Record<string, Record<string, string>> = {
  "koalaJohnny/answer": { id: "johnnyCaseId" },
  "koalaJohnny/write": { chatId: "threadId" },
  "practiceFacts/revoke": { id: "factId" },
  "practiceSources/passages": { versionId: "sourceVersionId" },
  "practiceSources/file": { versionId: "sourceVersionId" },
  "practiceChat/download": { versionId: "sourceVersionId" },
  "skills/*": { skillId: "taughtSkillId" },
  "agentSkills/*": { skillId: "agentSkillId" },
};
const NAME_KINDS: Record<string, string> = {
  assigneeBotId: "botId",
  botIds: "botId",
  expectedBotIds: "botId",
  chatId: "threadId",
  sourceMessageId: "messageId",
  replyToMessageId: "messageId",
  messageIds: "messageId",
  artifactIds: "artifactId",
  routineIds: "routineId",
  teamIds: "teamId",
};
/** People are not content: a person's identifier stays invented on both sides. */
const PEOPLE = new Set(["userId", "expectedUserId", "consultantId", "actorId", "readdUserIds"]);

/** Which record of a seeded space an identifier field of a procedure names, if any. */
export function kindOf(procedure: string, path: string): string | undefined {
  const key = path
    .split(".")
    .filter((part) => part !== "[]")
    .pop()!;
  if (PEOPLE.has(key)) return undefined;
  const scoped =
    FIELD_KINDS[procedure]?.[key] ?? FIELD_KINDS[`${procedure.split("/")[0]}/*`]?.[key];
  if (scoped) return scoped;
  if (key === "id" || key === "ids") return undefined;
  return NAME_KINDS[key] ?? key;
}

/** Calls that remove or close things run last, so the rest still finds Anna's records. */
export function isDestructive(path: string) {
  return /^(remove|delete|archive|clear|reset|leave|revoke|stop|cancel|teamRemove|boundaryRemove|grantRemove|deleteTranscript|setArchived|removeComment|removePerson|dismiss)/.test(
    path.split("/").pop()!,
  );
}

export type Answer = { status: number; text: string };

/** Every identifier an input sends. */
export function valuesIn(input: unknown) {
  const out: string[] = [];
  replaceIds(input, (_path, old) => {
    out.push(old);
    return old;
  });
  return out;
}

/** A reply with the identifiers that were sent, fresh identifiers and times taken out. */
export function normalized(reply: Answer, sent: string[], procedure?: string) {
  let text = reply.text;
  // This create route generates its own slug just like its fresh row ID; error replies stay exact.
  if (procedure === "mcp/servers/createPostizProfile" && reply.status === 200)
    text = text.replace(/"slug":"integration-[a-f0-9]{8}"/g, '"slug":"integration-<new>"');
  for (const id of sent) text = text.replaceAll(id, "<sent>");
  text = text
    .replace(
      /"[a-z0-9]{24,32}"|"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"/g,
      '"<new>"',
    )
    .replace(/"seq":\d+/g, '"seq":0')
    .replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, "<time>");
  return `${reply.status} ${text}`;
}

/** The records of a space a reply shows: its marker, in clear or base64, or identifiers not sent. */
export function leaksIn(
  reply: Answer,
  input: unknown,
  book: Record<string, string>,
  marker: string,
) {
  const sent = new Set(valuesIn(input));
  const found = Object.entries(book)
    .filter(
      ([, value]) =>
        typeof value === "string" &&
        value.length > 8 &&
        !sent.has(value) &&
        reply.text.includes(value),
    )
    .map(([kind]) => kind);
  if (reply.text.toLowerCase().includes(marker.toLowerCase())) found.push("marker");
  const encoded = Buffer.from(`${marker}`).toString("base64").slice(0, 12);
  if (reply.text.includes(encoded)) found.push("marker in base64");
  return found;
}
