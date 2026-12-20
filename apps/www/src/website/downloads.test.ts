import assert from "node:assert/strict";
import { test } from "node:test";
import { parseDownloads } from "./downloads";

const host = "releases.example.com";
const release = {
  status: "public",
  label: "Linux",
  fileType: "AppImage",
  architecture: "x64",
  version: "1.2.3",
  href: `https://${host}/app.AppImage`,
};

function catalog(entry: unknown, hosts = [host]) {
  return parseDownloads({ desktop: [entry], mobile: [] }, hosts);
}

test("only an approved exact host can serve a matching HTTPS package", () => {
  assert.deepEqual(catalog(release).desktop, [release]);
  assert.throws(() => catalog(release, []));
  for (const href of [
    "https://",
    `http://${host}/app.AppImage`,
    `https://sub.${host}/app.AppImage`,
    `https://${host}.example.com/app.AppImage`,
    `https://user:pass@${host}/app.AppImage`,
    `https://${host}:8443/app.AppImage`,
    `https://${host}/app.zip?name=app.AppImage`,
  ]) {
    assert.throws(() => catalog({ ...release, href }), href);
  }
});

test("configuration cannot authorize IP literals or internal names", () => {
  for (const name of [
    "localhost",
    "a.local",
    "a.internal",
    "a.home.arpa",
    "metadata.goog",
    "127.0.0.1",
    "10.0.0.1",
    "[::1]",
    "0x7f000001",
  ]) {
    assert.throws(
      () => catalog({ ...release, href: `https://${name}/app.AppImage` }, [name]),
      name,
    );
  }
});

test("a public release requires metadata and unpublished entries cannot include links", () => {
  for (const key of ["label", "fileType", "architecture", "version", "href"]) {
    assert.throws(() => catalog({ ...release, [key]: " " }), key);
  }
  for (const status of ["private", "unavailable"]) {
    const entry = { label: "Linux", status };
    assert.deepEqual(catalog(entry).desktop, [entry]);
    assert.throws(() => catalog({ ...entry, href: release.href }));
  }
});
