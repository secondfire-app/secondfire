import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OFFICIAL_SERVER_IMAGE, OFFICIAL_UPDATER_IMAGE } from "./deployment/compose-update.js";

// Koala's own images have no published registry yet: their defaults stay on the loopback
// namespace so nothing is pulled until a real registry is configured.
const KOALA_LOCAL_IMAGE = /^localhost\/koala-local(?:\/(?:app|computer|updater|pitr)(?:[:@]|$)|$)/;

// Third-party official images are ordinary upstream dependencies: same reference, tag and
// digest as upstream, written with the explicit Docker Hub host.
const POSTGRES_16 =
  "docker.io/library/postgres:16@sha256:e17e86066e5ef83e0952a9347f5c792b7ece00972e2aa787a6986f471b3dd3d5";
const POSTGRES_18 =
  "docker.io/library/postgres:18@sha256:edb0c08dc33befd0262ab3b5cf1c4f3f8cfd8b09e88c05b45adee29d6761ddb6";
const CADDY_2 =
  "docker.io/library/caddy:2@sha256:df7f1c2fb114453b951de51a98efc010db1655a92c2e86be6706714e2417a78d";
const BUSYBOX_1 = "docker.io/library/busybox:1";
const TAILSCALE =
  "docker.io/tailscale/tailscale:v1.94.2@sha256:95e528798bebe75f39b10e74e7051cf51188ee615934f232ba7ad06a3390ffa1";

// Koala fork, memoria: ricerca unica (23/11/2026). The fingerprint service is the publisher's own
// image, pinned by tag and digest like the others. It is never pulled (pull_policy: never): the
// operator loads it on the host, and the service runs only with the `impronte` profile.
const FINGERPRINTS =
  "ghcr.io/huggingface/text-embeddings-inference:cpu-1.9.4@sha256:2538ea1c9640d3763b15af668039d24172d063b42337b0c27796fc2be180c78d";

const THIRD_PARTY_DEFAULTS: Record<string, string[]> = {
  "packages/core/src/deployment/compose-update.ts": [],
  "infra/compose/docker-compose.yml": ["docker.io/library/postgres:18", BUSYBOX_1, TAILSCALE],
  "infra/compose/docker-compose.images.yml": [POSTGRES_16, BUSYBOX_1, TAILSCALE],
  "infra/compose/docker-compose.prod.yml": [POSTGRES_18, CADDY_2, TAILSCALE, FINGERPRINTS],
  "infra/compose/docker-compose.prod.docker.yml": [BUSYBOX_1],
  "infra/compose/.env.images.example": [],
  ".env.example": [],
  "packages/adapters/src/providers/computer/kubernetes/kubernetes-sandbox.ts": [],
  "packages/adapters/src/providers/computer/incus/incus-sandbox.ts": [],
  "packages/adapters/src/providers/computer/local-vm/apple-container-sandbox.ts": [],
  "apps/desktop/src/main/this-computer/native-stack.ts": [],
};

function imageReferences(file: string, source: string): string[] {
  const matches = [
    ...source.matchAll(
      /(?:PUBLISHED_IMAGE_REPO|DEFAULT_COMPUTER_IMAGE|COMPUTER_IMAGE)\s*=\s*["']([^"']+)/g,
    ),
    ...(file.endsWith(".yml") ? source.matchAll(/^\s*image:\s+(?!\$)(\S+)/gm) : []),
    ...source.matchAll(/^\w*IMAGE=(\S+)/gm),
    ...source.matchAll(/\$\{(?:\w*IMAGE):-([^}]+)\}/g),
  ];
  return matches.map(([, reference]) => reference ?? "");
}

function hasExplicitRegistryHost(reference: string): boolean {
  const [first, ...rest] = reference.split("/");
  if (!first || rest.length === 0) return false;
  return first === "localhost" || first.includes(".") || first.includes(":");
}

describe("Koala image defaults", () => {
  it("keeps cloud setup and downloaded Docker installers off", () => {
    const read = (file: string) =>
      readFileSync(new URL(`../../../${file}`, import.meta.url), "utf8");
    const setup = read("infra/cloud-init/setup-server.sh");
    expect(setup).toContain('readonly DOWNLOAD_BASE="${RAKAZO_DOWNLOAD_BASE:-}"');
    expect(setup.indexOf('[[ -n "$DOWNLOAD_BASE" ]] || fail')).toBeLessThan(
      setup.indexOf("curl -fsSL"),
    );
    expect(read("infra/cloud-init/user-data.yaml")).toMatch(/^runcmd: \[\]$/m);
    expect(read("infra/compose/install-images.sh")).not.toContain("https://get.docker.com");
  });

  it("keeps build images on the local registry namespace", () => {
    expect(OFFICIAL_SERVER_IMAGE).toBe("localhost/koala-local/app");
    expect(OFFICIAL_UPDATER_IMAGE).toBe("localhost/koala-local/updater");
  });

  it.each(Object.keys(THIRD_PARTY_DEFAULTS))("has no implicit public registry in %s", (file) => {
    const source = readFileSync(new URL(`../../../${file}`, import.meta.url), "utf8");
    expect(source).not.toMatch(/(?<!localhost\/)koala-local(?:["/])/);
    for (const reference of imageReferences(file, source)) {
      expect(hasExplicitRegistryHost(reference), reference).toBe(true);
    }
  });

  it.each(Object.entries(THIRD_PARTY_DEFAULTS))(
    "keeps localhost only for Koala images and upstream pins for third parties in %s",
    (file, expected) => {
      const source = readFileSync(new URL(`../../../${file}`, import.meta.url), "utf8");
      const references = imageReferences(file, source);
      for (const reference of references.filter((ref) => ref.startsWith("localhost"))) {
        expect(reference).toMatch(KOALA_LOCAL_IMAGE);
      }
      const thirdParty = [
        ...new Set(references.filter((ref) => !KOALA_LOCAL_IMAGE.test(ref))),
      ].sort();
      for (const reference of thirdParty)
        expect(
          reference === TAILSCALE ||
            reference === FINGERPRINTS ||
            /^docker\.io\/library\//.test(reference),
        ).toBe(true);
      expect(thirdParty).toEqual([...expected].sort());
    },
  );
});
