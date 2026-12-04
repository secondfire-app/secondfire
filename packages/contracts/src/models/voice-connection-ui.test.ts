import { describe, expect, it } from "vitest";
import { voiceConnectionForm } from "./voice-connection-ui.js";

const entry = {
  id: "xai",
  modelConnections: [{ id: "a".repeat(64), label: "xAI" }],
  modelSignIn: "Sign in",
};
const form = (
  credential: { hasKey: boolean; modelCredentialId?: string } | undefined,
  overrides: Partial<typeof entry> = {},
) =>
  voiceConnectionForm({ entry: { ...entry, ...overrides }, credential, apiKey: "", baseUrl: "" });

describe("voiceConnectionForm", () => {
  it("offers the company's named models before voice connects, and nothing once linked", () => {
    expect(form(undefined)).toMatchObject({
      linked: false,
      modelConnections: entry.modelConnections,
      modelSignIn: undefined,
    });
    expect(form({ hasKey: false, modelCredentialId: "a".repeat(64) })).toEqual({
      linked: true,
      canConnect: false,
      serverEndpoint: false,
      minKeyLength: 8,
      modelConnections: [],
      modelSignIn: undefined,
    });
    // An old unbound connection must be explicitly reassigned.
    expect(form({ hasKey: false })).toMatchObject({
      linked: false,
      modelConnections: entry.modelConnections,
    });
  });

  it("lets a key-based voice connection move to a Models connection", () => {
    expect(form({ hasKey: true })).toMatchObject({
      linked: false,
      modelConnections: entry.modelConnections,
      modelSignIn: undefined,
    });
  });

  it("lets a working link move to another of the company's named models", () => {
    const two = [
      { id: "a".repeat(64), label: "xAI" },
      { id: "b".repeat(64), label: "xAI 2" },
    ];
    expect(
      form({ hasKey: false, modelCredentialId: "a".repeat(64) }, { modelConnections: two }),
    ).toEqual({
      linked: true,
      canConnect: false,
      serverEndpoint: false,
      minKeyLength: 8,
      modelConnections: [two[1]],
      modelSignIn: undefined,
    });
    // A link that names no connection may be on either, so both are offered.
    expect(form({ hasKey: false }, { modelConnections: two })).toMatchObject({
      linked: false,
      modelConnections: two,
    });
  });

  it("offers the choices again once the model connection a link uses is gone", () => {
    const replacement = [{ id: "b".repeat(64), label: "xAI 2" }];
    expect(
      form({ hasKey: false, modelCredentialId: "a".repeat(64) }, { modelConnections: replacement }),
    ).toMatchObject({ linked: false, modelConnections: replacement, modelSignIn: undefined });
    for (const credential of [
      { hasKey: false, modelCredentialId: "a".repeat(64) },
      { hasKey: false },
    ]) {
      expect(form(credential, { modelConnections: [] })).toMatchObject({
        linked: false,
        modelConnections: [],
        modelSignIn: undefined,
      });
    }
  });
  it("accepts local voice and refuses personal keys, URLs and stale model IDs", () => {
    for (const id of ["openai-compatible", "xai", "macos"])
      expect(
        voiceConnectionForm({
          entry: { id, modelConnections: [{ id: "old", label: "legacy" }] },
          credential: undefined,
          apiKey: "invented",
          baseUrl: "https://example.test",
        }),
      ).toEqual({
        linked: false,
        canConnect: id === "macos",
        serverEndpoint: false,
        minKeyLength: id === "macos" ? 0 : 8,
        modelConnections: [],
        modelSignIn: undefined,
      });
  });
});
