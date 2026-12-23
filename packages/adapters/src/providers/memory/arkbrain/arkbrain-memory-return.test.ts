import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import type { ArkbrainClient } from "./arkbrain-client.js";
import { ArkbrainRequestError } from "./arkbrain-client.js";
import { readExports, rebuildBase } from "./arkbrain-memory-return.js";
import { MemoryMigrationStop } from "./arkbrain-memory-transition.js";

const office = "space-ufficio";
const bot = "bot-cedro";
const group = { space_id: office, remote_id: randomUUID(), scope_id: randomUUID() };
const people = { nora: randomUUID(), ada: randomUUID(), ivo: randomUUID() };
const directory = {
  groups: new Map([[office, { ...group, remote_space_id: randomUUID() }]]),
  people: new Map(
    Object.entries(people).map(([user, remote]) => [
      user,
      { user_id: user, remote_id: remote, scope_id: randomUUID() },
    ]),
  ),
};
const shape = {
  owners: new Map([[office, "nora"]]),
  bots: new Map([[bot, office]]),
  members: new Set([JSON.stringify([office, "nora"]), JSON.stringify([office, "ada"])]),
};

const personNote = (author: string, path: string, label = "secondfire-note") => {
  const id = randomUUID();
  const at = "2026-11-20T09:00:00.000Z";
  return {
    id,
    scope_id: group.scope_id,
    audience: "person" as const,
    author_id: author,
    parent_id: null,
    created_at: at,
    revisions: [
      {
        document_id: id,
        revision: 1,
        author_id: author,
        state: "active" as const,
        sensitivity: 1,
        path,
        title: path,
        body: "Preferisco il preventivo in PDF.",
        labels: [label],
        metadata: { spaceId: office, botId: bot },
        created_at: at,
      },
    ],
  };
};

it("brings a group note visible to one person back as that person's private note", () => {
  const { snapshot, archive } = rebuildBase(
    "org-acero",
    {
      documents: [
        personNote(people.ada, "preventivi.md", "koala-note"),
        personNote(people.ivo, "turni.md"),
      ],
      events: [],
    },
    directory,
    shape,
  );
  // Ivo is no longer in the space: his note goes to the space owner.
  expect(
    snapshot.privateNotes.map(({ memberUserId, botId, path }) => [memberUserId, botId, path]),
  ).toEqual([
    ["ada", bot, "preventivi.md"],
    ["nora", bot, "turni.md"],
  ]);
  expect(archive.documents).toEqual([]);
});

it("stops the return when a linked group or person cannot be exported", async () => {
  const client = (async (_method: string, path: string) => {
    if (path.includes(people.ivo)) throw new ArkbrainRequestError(404, undefined, "not_found");
    return { data: { documents: [], document_revisions: [], events: [] } };
  }) as ArkbrainClient;
  const stop = await readExports(client, directory).catch((error: unknown) => error);
  expect(stop).toBeInstanceOf(MemoryMigrationStop);
  expect(stop).toMatchObject({ reason: "export_missing" });
});
