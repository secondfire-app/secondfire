import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

interface ComposeService {
  image?: string;
  profiles?: string[];
  pull_policy?: string;
  build?: unknown;
  command?: unknown;
  env_file?: unknown;
  /** YAML may parse unquoted scalars as null/number/boolean. */
  environment?: Record<string, unknown>;
  volumes?: string[];
  ports?: unknown[];
  user?: string;
  restart?: string;
  network_mode?: string;
  networks?: string[];
}

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const composeFile = path.resolve(repoRoot, "infra/compose/docker-compose.images.yml");
const compose = parse(readFileSync(composeFile, "utf8"), { merge: true }) as {
  services: Record<string, ComposeService>;
};

const interpolated = (name: string, fallback = "") => `\${${name}:-${fallback}}`;

const appServices = ["api", "worker", "web", "supervisor", "migrate"] as const;
/** Koala's own images: local names built or preloaded on the Docker host, never downloaded. */
const FIRST_PARTY_IMAGE = /localhost\/koala-local\/([a-z0-9][a-z0-9._-]*)/g;

function firstPartyImageNames(value: unknown): string[] {
  if (typeof value !== "string") return [];
  return [...value.matchAll(FIRST_PARTY_IMAGE)].map((match) => match[1] ?? "");
}

/**
 * The images compose file is the no-checkout happy path. It must stay pull-only and self-contained
 * so operators can drop it next to a .env outside any git worktree. Local Docker computers run via
 * an in-stack supervisor (app image + docker.sock) that stays unpublished on the host.
 */
describe("the images compose file", () => {
  it("runs postgres, app roles, supervisor, and a published computer image", () => {
    expect(Object.keys(compose.services).sort()).toEqual([
      "api",
      "computer",
      "data-init",
      "migrate",
      "postgres",
      "supervisor",
      "tailscale",
      "tailscale-ingress",
      "updater",
      "web",
      "worker",
    ]);
    for (const service of appServices) {
      expect(compose.services[service]?.image).toBe(
        // biome-ignore lint/suspicious/noTemplateCurlyInString: this is the literal Compose expression
        "${RAKAZO_IMAGE:-localhost/koala-local/app}:${RAKAZO_IMAGE_TAG:-edge}",
      );
      expect(compose.services[service]?.image).toContain("RAKAZO_IMAGE_TAG");
    }
    expect(compose.services.computer?.image).toBe(
      // biome-ignore lint/suspicious/noTemplateCurlyInString: this is the literal Compose expression
      "${RAKAZO_COMPUTER_IMAGE:-localhost/koala-local/computer}:${RAKAZO_COMPUTER_IMAGE_TAG:-edge}",
    );
    expect(compose.services.computer?.pull_policy).toBe("missing");
    expect(compose.services.postgres?.image).toMatch(
      /^\$\{POSTGRES_IMAGE:-docker\.io\/library\/postgres:16@sha256:[0-9a-f]{64}\}$/,
    );
    expect(compose.services["data-init"]?.image).toMatch(
      /^\$\{BUSYBOX_IMAGE:-docker\.io\/library\/busybox:1\}$/,
    );
  });

  it("skips non-string Compose environment scalars when collecting image names", () => {
    expect(firstPartyImageNames(null)).toEqual([]);
    expect(firstPartyImageNames(true)).toEqual([]);
    expect(firstPartyImageNames(7091)).toEqual([]);
    expect(firstPartyImageNames("localhost/koala-local/computer:edge")).toEqual(["computer"]);
  });

  it("defaults application and computer images to local Koala builds", () => {
    for (const name of appServices) {
      expect(compose.services[name]?.image).toContain("RAKAZO_IMAGE_TAG:-edge");
    }
    expect(compose.services.computer?.image).toContain("RAKAZO_COMPUTER_IMAGE_TAG:-edge");
    const template = readFileSync(path.join(repoRoot, "infra/compose/.env.images.example"), "utf8");
    expect(template).toContain("RAKAZO_IMAGE_TAG=edge\n");
    expect(template).toContain("RAKAZO_COMPUTER_IMAGE_TAG=edge\n");
  });

  it("keeps the optional scheduled updater private and disabled by default", () => {
    const updater = compose.services.updater;
    expect(updater?.profiles).toEqual(["updater"]);
    expect(updater?.environment?.RAKAZO_COMPUTER_IMAGE).toBe(
      interpolated("RAKAZO_COMPUTER_IMAGE", "localhost/koala-local/computer"),
    );
    expect(updater?.ports).toBeUndefined();
    expect(updater?.env_file).toBeUndefined();
    expect(updater?.build).toBeUndefined();
    expect(updater?.networks).toEqual(["control"]);
    expect(updater?.environment?.RAKAZO_AUTO_UPDATE_INTERVAL_HOURS).toBe("0");
    expect(updater?.environment?.RAKAZO_COMPOSE_FILE).toBe(
      interpolated("RAKAZO_COMPOSE_FILE", "docker-compose.images.yml"),
    );
    expect(updater?.environment?.RAKAZO_UPDATE_SERVICES).toBe(
      interpolated("RAKAZO_UPDATE_SERVICES", "supervisor,computer"),
    );
    expect(updater?.volumes).toContain(
      `${interpolated("RAKAZO_DEPLOY_DIR", "/srv/rakazo")}:${interpolated("RAKAZO_DEPLOY_DIR", "/srv/rakazo")}`,
    );
    expect(compose.services.api?.environment?.RAKAZO_UPDATER_TOKEN).toBeUndefined();
    expect(compose.services.worker?.environment?.RAKAZO_UPDATER_TOKEN).toBeUndefined();
  });

  it("references only the Koala images app and computer, and runs the computer it names", () => {
    const referenced = new Set<string>();
    for (const service of Object.values(compose.services)) {
      for (const name of firstPartyImageNames(service.image)) referenced.add(name);
      for (const value of Object.values(service.environment ?? {})) {
        for (const name of firstPartyImageNames(value)) referenced.add(name);
      }
    }
    expect([...referenced].sort()).toEqual(["app", "computer", "updater"]);
    expect(compose.services.supervisor?.environment?.RAKAZO_COMPUTER_IMAGE).toBe(
      compose.services.computer?.image,
    );
  });

  it("passes optional HTTP(S)_PROXY / NO_PROXY into api and worker", () => {
    for (const name of ["api", "worker"] as const) {
      const env = compose.services[name]?.environment ?? {};
      expect(env.HTTP_PROXY).toBe("${HTTP_PROXY:-${http_proxy:-}}");
      expect(env.HTTPS_PROXY).toBe("${HTTPS_PROXY:-${https_proxy:-}}");
      expect(env.NO_PROXY).toBe("${NO_PROXY:-${no_proxy:-}}");
      expect(env.http_proxy).toBe("${http_proxy:-${HTTP_PROXY:-}}");
      expect(env.https_proxy).toBe("${https_proxy:-${HTTPS_PROXY:-}}");
      expect(env.no_proxy).toBe("${no_proxy:-${NO_PROXY:-}}");
    }
  });

  it("does not allocate a default network for offline init services", () => {
    for (const name of ["computer", "data-init"]) {
      expect(compose.services[name]?.network_mode).toBe("none");
      expect(compose.services[name]?.networks).toBeUndefined();
    }
    for (const name of ["postgres", ...appServices]) {
      expect(compose.services[name]?.networks?.length).toBeGreaterThan(0);
    }
    // Migrations only reach the database, never the internet.
    expect(compose.services.migrate?.networks).toEqual(["data"]);
  });

  it("never builds from a checkout", () => {
    for (const service of Object.values(compose.services)) {
      expect(service.build).toBeUndefined();
    }
  });

  it("passes secrets from the --env-file by name instead of loading the whole file", () => {
    for (const service of ["api", "worker"]) {
      expect(compose.services[service]?.env_file).toBeUndefined();
      // A key with no value is filled from the --env-file when set and left unset otherwise.
      expect(compose.services[service]?.environment).toHaveProperty("ENCRYPTION_KEY", null);
      expect(compose.services[service]?.environment).toHaveProperty("OPENROUTER_API_KEY", null);
    }
  });

  it("defaults API and worker to Docker computers via the supervisor", () => {
    expect(compose.services.api?.environment?.SANDBOX_PROVIDER).toContain("docker");
    expect(compose.services.worker?.environment?.SANDBOX_PROVIDER).toContain("docker");
    expect(compose.services.api?.environment?.SANDBOX_SUPERVISOR_URL).toBe(
      "http://supervisor:7091",
    );
    expect(compose.services.worker?.environment?.SANDBOX_SUPERVISOR_URL).toBe(
      "http://supervisor:7091",
    );
  });

  it("keeps Docker access on the supervisor and opt-in updater only", () => {
    for (const [name, service] of Object.entries(compose.services)) {
      const hasSocket = (service.volumes ?? []).some((volume) => volume.includes("docker.sock"));
      if (name === "supervisor") {
        expect(hasSocket).toBe(true);
        expect(service.ports).toBeUndefined();
        expect(service.user).toBe("root");
        expect(String(service.command)).toContain("sandbox-supervisor");
      } else if (name === "updater") {
        expect(hasSocket).toBe(true);
        expect(service.profiles).toEqual(["updater"]);
        expect(service.ports).toBeUndefined();
      } else {
        expect(hasSocket).toBe(false);
      }
    }
  });

  it("defaults the configurable web bind to loopback and keeps the API private", () => {
    expect(compose.services.web?.ports).toEqual([
      "${RAKAZO_WEB_BIND:-127.0.0.1}:${RAKAZO_WEB_PORT:-5173}:5173",
    ]);
    expect(compose.services.api?.ports).toEqual(["127.0.0.1:${RAKAZO_API_PORT:-3100}:3100"]);
    for (const key of ["BETTER_AUTH_URL", "WEB_ORIGIN", "API_URL"]) {
      expect(compose.services.api?.environment?.[key]).toBe(`\${${key}:-http://127.0.0.1:5173}`);
    }
    expect(compose.services.postgres?.ports).toBeUndefined();
    expect(compose.services.supervisor?.ports).toBeUndefined();
  });

  it("passes logging variables to the supervisor without putting them on computer containers", () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: this is the literal Compose expression
    expect(compose.services.supervisor?.environment?.AXIOM_TOKEN).toBe("${AXIOM_TOKEN:-}");
    // biome-ignore lint/suspicious/noTemplateCurlyInString: this is the literal Compose expression
    expect(compose.services.supervisor?.environment?.AXIOM_DATASET).toBe("${AXIOM_DATASET:-}");
    // biome-ignore lint/suspicious/noTemplateCurlyInString: this is the literal Compose expression
    expect(compose.services.supervisor?.environment?.SENTRY_DSN).toBe("${SENTRY_DSN:-}");
    expect(compose.services.computer?.environment?.AXIOM_TOKEN).toBeUndefined();
    expect(compose.services.computer?.environment?.SENTRY_DSN).toBeUndefined();
    expect(compose.services.computer?.environment?.LOG_LEVEL).toBeUndefined();
  });
});
