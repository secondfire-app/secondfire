import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { configuredPilotDeliveries } from "./deliveries.js";
import { johnnyEnabled, johnnyReviewer } from "./johnny/protocol.js";
import { gatewayModels } from "./models/config.js";
import {
  pilotEnabled,
  pilotLiveMemoryModelAllowed,
  pilotLiveWithoutChatAllowed,
  pilotPublicMcpDirectoryAllowed,
  pilotWorkspaceAppEnabled,
} from "./runtime.js";
import { loadWebAliasAccessConfig } from "./web-alias-access.js";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

afterEach(() => vi.unstubAllEnvs());

describe("dual-read SECONDFIRE_* and KOALA_* runtime settings", () => {
  it("supports old-only, new-only, and both-set precedence for pilot switches", () => {
    vi.stubEnv("SECONDFIRE_PILOT", "");
    vi.stubEnv("KOALA_PILOT", "1");
    expect(pilotEnabled()).toBe(true);

    vi.stubEnv("SECONDFIRE_PILOT", "1");
    vi.stubEnv("KOALA_PILOT", "");
    expect(pilotEnabled()).toBe(true);

    vi.stubEnv("SECONDFIRE_PILOT", "0");
    vi.stubEnv("KOALA_PILOT", "1");
    expect(pilotEnabled()).toBe(false);

    vi.stubEnv("SECONDFIRE_PILOT", "1");
    vi.stubEnv("KOALA_PILOT", "0");
    expect(pilotEnabled()).toBe(true);
  });

  it("preserves explicit empty SECONDFIRE_DISABLED_WORKSPACE_APPS vs fallback", () => {
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    vi.stubEnv("KOALA_DISABLED_WORKSPACE_APPS", "mail,calendar,collections");
    expect(pilotWorkspaceAppEnabled("mail")).toBe(false);

    vi.stubEnv("SECONDFIRE_DISABLED_WORKSPACE_APPS", "");
    expect(pilotWorkspaceAppEnabled("mail")).toBe(true);
    expect(pilotWorkspaceAppEnabled("calendar")).toBe(true);
    expect(pilotWorkspaceAppEnabled("collections")).toBe(true);
  });

  it("keeps the paid model for live memory off until the installation chooses it", () => {
    expect(pilotLiveMemoryModelAllowed()).toBe(true);
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    expect(pilotLiveMemoryModelAllowed()).toBe(false);
    vi.stubEnv("SECONDFIRE_LIVE_MEMORY_MODEL", "1");
    expect(pilotLiveMemoryModelAllowed()).toBe(true);
  });

  it("reads live-without-chat, johnny, deliveries, gateway models, and web alias with either prefix", () => {
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    vi.stubEnv("SECONDFIRE_LIVE_WITHOUT_CHAT", "1");
    expect(pilotLiveWithoutChatAllowed()).toBe(true);
    expect(pilotPublicMcpDirectoryAllowed({ SECONDFIRE_PILOT: "1" })).toBe(false);
    expect(pilotPublicMcpDirectoryAllowed({ KOALA_PILOT: "1" })).toBe(false);

    vi.stubEnv("SECONDFIRE_JOHNNY_ENABLED", "true");
    vi.stubEnv("SECONDFIRE_JOHNNY_REVIEWER_USER_ID", "rev-1");
    expect(johnnyEnabled()).toBe(true);
    expect(johnnyReviewer()).toBe("rev-1");

    vi.stubEnv("SECONDFIRE_PILOT_DELIVERY_URLS", "http://127.0.0.1:4123/hook");
    expect(configuredPilotDeliveries().map((u) => u.href)).toEqual(["http://127.0.0.1:4123/hook"]);

    vi.stubEnv("SECONDFIRE_GATEWAY_MODELS", "");
    vi.stubEnv("KOALA_GATEWAY_MODELS", "");
    expect(gatewayModels()).toBeUndefined();

    const alias = loadWebAliasAccessConfig({
      SECONDFIRE_WEB_ALIAS_ORIGIN: "https://alias.example.test",
      SECONDFIRE_WEB_ALIAS_ORGANIZATION_ID: "org-1",
      SECONDFIRE_WEB_ALIAS_SPACE_ID: "space-1",
      SECONDFIRE_WEB_ALIAS_ALLOWED_USER_IDS: "user-1",
    });
    expect(alias?.origin).toBe("https://alias.example.test");
    expect(alias?.organizationId).toBe("org-1");
  });
});

describe("Compose overlays dual-read and dual-forward settings", () => {
  it("forwards both SECONDFIRE_* and KOALA_* with identical expressions in docker-compose.pilot.yml", () => {
    const raw = readFileSync(
      path.join(repoRoot, "apps/secondfire/docker-compose.pilot.yml"),
      "utf8",
    );

    expect(raw).toContain('SECONDFIRE_PILOT: "1"');
    expect(raw).toContain('KOALA_PILOT: "1"');

    // Disabled workspace apps uses `-` (without `:`) so empty string means "disable nothing".
    const expectedDisabled = `\${SECONDFIRE_DISABLED_WORKSPACE_APPS-\${KOALA_DISABLED_WORKSPACE_APPS-mail,calendar,collections}}`;
    expect(raw).toContain(`SECONDFIRE_DISABLED_WORKSPACE_APPS: ${expectedDisabled}`);
    expect(raw).toContain(`KOALA_DISABLED_WORKSPACE_APPS: ${expectedDisabled}`);

    for (const suffix of [
      "GATEWAY_MODELS",
      "NEWS_FILE",
      "JOHNNY_ENABLED",
      "JOHNNY_REVIEWER_USER_ID",
      "PILOT_DELIVERY_URLS",
      "WEB_ALIAS_ORIGIN",
      "WEB_ALIAS_ORGANIZATION_ID",
      "WEB_ALIAS_SPACE_ID",
      "WEB_ALIAS_ALLOWED_USER_IDS",
      "WEB_ALIAS_FULL_ACCESS_USER_IDS",
      "WEB_ALIAS_TRANSITION_ORIGINS",
      "EMAIL_CHANGE_ENABLED",
      "LIVE_WITHOUT_CHAT",
    ]) {
      const expr = `\${SECONDFIRE_${suffix}:-\${KOALA_${suffix}:-}}`;
      expect(raw).toContain(`SECONDFIRE_${suffix}: ${expr}`);
      expect(raw).toContain(`KOALA_${suffix}: ${expr}`);
    }
  });

  it("keeps required error semantics (:?) and dual-forwarding in arkbrain and downloads overlays", () => {
    const arkbrain = readFileSync(
      path.join(repoRoot, "apps/secondfire/docker-compose.arkbrain-socket.yml"),
      "utf8",
    );
    expect(arkbrain).toContain(
      `SECONDFIRE_ARKBRAIN_ALLOWED_SOCKETS: \${SECONDFIRE_ARKBRAIN_ALLOWED_SOCKETS:-\${KOALA_ARKBRAIN_ALLOWED_SOCKETS:?Set the allowed Arkbrain socket paths}}`,
    );
    expect(arkbrain).toContain(
      `KOALA_ARKBRAIN_ALLOWED_SOCKETS: \${SECONDFIRE_ARKBRAIN_ALLOWED_SOCKETS:-\${KOALA_ARKBRAIN_ALLOWED_SOCKETS:?Set the allowed Arkbrain socket paths}}`,
    );
    expect(arkbrain).toContain(
      `\${SECONDFIRE_ARKBRAIN_SOCKET_GID:-\${KOALA_ARKBRAIN_SOCKET_GID:?Set the Arkbrain socket group ID}}`,
    );
    expect(arkbrain).toContain(
      `\${SECONDFIRE_ARKBRAIN_SOCKET_DIR:-\${KOALA_ARKBRAIN_SOCKET_DIR:?Set the Arkbrain socket directory}}`,
    );

    const downloads = readFileSync(
      path.join(repoRoot, "apps/secondfire/docker-compose.desktop-downloads.yml"),
      "utf8",
    );
    expect(downloads).toContain(
      `\${SECONDFIRE_DESKTOP_DOWNLOADS_DIR:-\${KOALA_DESKTOP_DOWNLOADS_DIR:?Set the desktop downloads directory}}`,
    );
  });
});

describe("Expo static EXPO_PUBLIC_* dual-read", () => {
  it("writes static process.env.EXPO_PUBLIC_SECONDFIRE_* alongside every EXPO_PUBLIC_KOALA_* read", () => {
    const files = execFileSync(
      "git",
      ["grep", "-l", "EXPO_PUBLIC_KOALA_", "apps/mobile/", "packages/secondfire-brand/"],
      { cwd: repoRoot, encoding: "utf8" },
    )
      .split("\n")
      .filter((file) => file && !file.includes(".test.") && !file.includes(".spec."));

    expect(files.length).toBeGreaterThan(25);
    for (const file of files) {
      const text = readFileSync(path.join(repoRoot, file), "utf8");
      for (const match of text.matchAll(/process\.env\.EXPO_PUBLIC_KOALA_([A-Z0-9_]+)/g)) {
        const suffix = match[1];
        expect(text, `${file} must statically read EXPO_PUBLIC_SECONDFIRE_${suffix}`).toContain(
          `process.env.EXPO_PUBLIC_SECONDFIRE_${suffix}`,
        );
      }
    }
  });

  it("enables Secondfire mobile config with either EXPO_PUBLIC_SECONDFIRE_PILOT or EXPO_PUBLIC_KOALA_PILOT", () => {
    const require = createRequire(import.meta.url);
    const { withSecondfireMobileConfig } = require(
      path.join(repoRoot, "apps/mobile/secondfire-app-config.cjs"),
    ) as {
      withSecondfireMobileConfig: (
        root: string,
        configure: (ctx: unknown, bundleId?: string) => Record<string, unknown>,
      ) => (ctx: unknown) => Record<string, unknown>;
    };
    const wrapped = withSecondfireMobileConfig(path.join(repoRoot, "apps/mobile"), (_ctx, id) => ({
      name: "Rakazo",
      bundleId: id ?? "com.rakazo.app",
      ios: {},
      android: {},
    }));

    vi.stubEnv("EXPO_PUBLIC_SECONDFIRE_PILOT", "1");
    vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "");
    expect(wrapped({}).name).toBe("Secondfire");

    vi.stubEnv("EXPO_PUBLIC_SECONDFIRE_PILOT", "");
    vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "1");
    expect(wrapped({}).name).toBe("Secondfire");

    vi.stubEnv("EXPO_PUBLIC_SECONDFIRE_PILOT", "0");
    vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "1");
    expect(wrapped({}).name).toBe("Rakazo");
  });
});
