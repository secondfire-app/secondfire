import { describe, expect, it } from "vitest";
import type { KoalaJohnnyChatStatus } from "./koala-johnny-status.js";
import {
  isKoalaJohnnyStatusEvent,
  KOALA_JOHNNY_STATUS_CONFIRM_MS,
  KOALA_JOHNNY_STATUS_MAX_AGE_MS,
  KOALA_JOHNNY_STATUS_NOTE_MAX,
  KOALA_JOHNNY_STATUS_SILENT_MS,
  koalaJohnnyCleanNote,
  koalaJohnnyPhase,
  koalaJohnnyStatusExpired,
} from "./koala-johnny-status.js";

const created = Date.parse("2026-11-22T09:00:00.000Z");
const at = (ms: number) => new Date(created + ms).toISOString();

function status(patch: Partial<KoalaJohnnyChatStatus> = {}): KoalaJohnnyChatStatus {
  return {
    caseId: "caso-inventato",
    createdAt: at(0),
    confirmBy: at(KOALA_JOHNNY_STATUS_CONFIRM_MS),
    deliveredAt: null,
    lastActivityAt: null,
    note: null,
    bridgeConnected: true,
    ...patch,
  };
}

describe("the state of a Johnny case shown in its chat", () => {
  it("says «received» right after the send, while the bridge is connected", () => {
    const view = koalaJohnnyPhase(status(), created + 2_000);
    expect(view.phase).toBe("received");
    expect(view.nextChangeAt).toBe(created + KOALA_JOHNNY_STATUS_CONFIRM_MS);
  });

  it("never says «working» before the bridge confirmed the hand-over", () => {
    for (const ms of [0, 1_000, 59_999, 60_000, 10 * 60_000, 60 * 60_000])
      for (const bridgeConnected of [true, false])
        expect(koalaJohnnyPhase(status({ bridgeConnected }), created + ms).phase).not.toBe(
          "working",
        );
  });

  it("says «not connected» at once when the bridge is not connected", () => {
    const view = koalaJohnnyPhase(status({ bridgeConnected: false }), created + 1_000);
    expect(view).toEqual({ phase: "offline", minutes: 0, nextChangeAt: null });
  });

  it("says «not connected» when the bridge does not confirm within 60 seconds", () => {
    expect(koalaJohnnyPhase(status(), created + 59_999).phase).toBe("received");
    expect(koalaJohnnyPhase(status(), created + 60_000).phase).toBe("offline");
  });

  it("waits for the window of a followed chat before saying «not connected»", () => {
    const follow = status({ confirmBy: at(KOALA_JOHNNY_STATUS_CONFIRM_MS + 25_000) });
    expect(koalaJohnnyPhase(follow, created + 70_000).phase).toBe("received");
    expect(koalaJohnnyPhase(follow, created + 85_000).phase).toBe("offline");
  });

  it("passes from «not connected» to «working» when the bridge confirms later", () => {
    const late = status({ bridgeConnected: false, deliveredAt: at(5 * 60_000) });
    expect(koalaJohnnyPhase(late, created + 5 * 60_000 + 1_000).phase).toBe("working");
  });

  it("says «working» once handed over, with the minutes after the first one", () => {
    const delivered = status({ deliveredAt: at(3_000) });
    expect(koalaJohnnyPhase(delivered, created + 4_000)).toEqual({
      phase: "working",
      minutes: 0,
      nextChangeAt: created + 3_000 + KOALA_JOHNNY_STATUS_SILENT_MS,
    });
    expect(koalaJohnnyPhase(delivered, created + 3_000 + 59_999).minutes).toBe(0);
    expect(koalaJohnnyPhase(delivered, created + 3_000 + 60_000).minutes).toBe(1);
    expect(koalaJohnnyPhase(delivered, created + 3_000 + 3 * 60_000 + 30_000).minutes).toBe(3);
  });

  it("shows the direction's note in place of «working»", () => {
    const noted = status({
      deliveredAt: at(3_000),
      lastActivityAt: at(40_000),
      note: "sto guardando la schermata",
    });
    expect(koalaJohnnyPhase(noted, created + 50_000).phase).toBe("note");
  });

  it("says «has not answered yet» after 15 minutes without an answer or a note", () => {
    const delivered = status({ deliveredAt: at(0) });
    expect(koalaJohnnyPhase(delivered, created + KOALA_JOHNNY_STATUS_SILENT_MS - 1).phase).toBe(
      "working",
    );
    expect(koalaJohnnyPhase(delivered, created + KOALA_JOHNNY_STATUS_SILENT_MS)).toEqual({
      phase: "silent",
      minutes: 15,
      nextChangeAt: null,
    });
  });

  it("counts the 15 minutes from the last note", () => {
    const noted = status({
      deliveredAt: at(0),
      lastActivityAt: at(14 * 60_000),
      note: "provo sul server",
    });
    expect(koalaJohnnyPhase(noted, created + 20 * 60_000).phase).toBe("note");
    expect(koalaJohnnyPhase(noted, created + 29 * 60_000).phase).toBe("silent");
  });

  it("treats an unreadable moment as missing instead of inventing work", () => {
    const broken = status({ deliveredAt: "non una data" });
    expect(koalaJohnnyPhase(broken, created + 1_000).phase).toBe("received");
  });
});

describe("a case nobody closed", () => {
  it("keeps its line for a day and not longer", () => {
    expect(koalaJohnnyStatusExpired(created, created + KOALA_JOHNNY_STATUS_MAX_AGE_MS)).toBe(false);
    expect(koalaJohnnyStatusExpired(created, created + KOALA_JOHNNY_STATUS_MAX_AGE_MS + 1)).toBe(
      true,
    );
  });
});

describe("the direction's note", () => {
  it("keeps plain words as they are", () => {
    expect(koalaJohnnyCleanNote("  sto guardando la schermata ")).toBe(
      "sto guardando la schermata",
    );
  });

  it("folds lines and control characters into single spaces", () => {
    expect(koalaJohnnyCleanNote("riga uno\n\nriga\tdue\u001b[31m rossa\u0007")).toBe(
      "riga uno riga due [31m rossa",
    );
  });

  it("drops zero-width and direction-changing characters", () => {
    expect(koalaJohnnyCleanNote("ok‮gnp.exe​⁦fine﻿")).toBe("ok gnp.exe fine");
  });

  it("cuts a long note to 80 characters with an ellipsis", () => {
    const cut = koalaJohnnyCleanNote("parola ".repeat(40));
    expect([...cut]).toHaveLength(KOALA_JOHNNY_STATUS_NOTE_MAX);
    expect(cut.endsWith("…")).toBe(true);
    expect(koalaJohnnyCleanNote("a".repeat(80))).toBe("a".repeat(80));
  });

  it("counts characters, not halves of an emoji", () => {
    const cut = koalaJohnnyCleanNote("🐨".repeat(100));
    expect([...cut]).toHaveLength(KOALA_JOHNNY_STATUS_NOTE_MAX);
    expect(cut).toBe(`${"🐨".repeat(79)}…`);
  });

  it("is empty when nothing readable is left", () => {
    expect(koalaJohnnyCleanNote(" \n​\u0000 ")).toBe("");
  });
});

describe("the live event of a state change", () => {
  it("is a thread.meta event that names the case", () => {
    expect(
      isKoalaJohnnyStatusEvent({ type: "thread.meta", payload: { koalaJohnnyStatus: "caso" } }),
    ).toBe(true);
    expect(isKoalaJohnnyStatusEvent({ type: "thread.meta", payload: { notice: "stuck" } })).toBe(
      false,
    );
    expect(
      isKoalaJohnnyStatusEvent({
        type: "thread.message.created",
        payload: { koalaJohnnyStatus: "caso" },
      }),
    ).toBe(false);
  });
});
