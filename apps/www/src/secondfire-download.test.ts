import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchDownload } from "../api/download.js";

test("Secondfire never looks up or redirects to upstream installers", async () => {
  let lookups = 0;
  const fetchRelease = async () => {
    lookups++;
    return Response.json({
      assets: [{ name: "desktop.dmg", browser_download_url: "https://example.test/desktop.dmg" }],
    });
  };
  for (const query of ["", "?platform=mac", "?platform=windows", "?platform=linux", "?platform="]) {
    const request = new Request(`https://example.test/api/download${query}`);
    const response = await fetchDownload(request, fetchRelease);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("location"), null);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  assert.equal(lookups, 0);
});
