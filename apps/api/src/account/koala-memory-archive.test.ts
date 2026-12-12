import { unzipSync } from "fflate";
import { expect, it } from "vitest";
import { zipKoalaMemoryArchive } from "./koala-memory-archive.js";

it("returns the Arkbrain JSON and Italian README as a private ZIP download", async () => {
  const data = { person_id: "invented", data: { events: [{ body: "An invented reminder" }] } };
  async function* exports() {
    yield { path: "person.json", data };
  }
  const response = await zipKoalaMemoryArchive(exports(), "person", new AbortController().signal);
  expect(response.headers.get("content-disposition")).toContain("koala-memory-person.zip");
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
  const decoder = new TextDecoder();
  expect(Object.keys(files)).toEqual(["LEGGIMI.txt", "person.json"]);
  expect(decoder.decode(files["LEGGIMI.txt"])).toContain("Archivio della memoria");
  expect(JSON.parse(decoder.decode(files["person.json"]))).toEqual(data);
});
