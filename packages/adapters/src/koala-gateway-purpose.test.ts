import { describe, expect, it } from "vitest";
import { koalaGatewayCallPurpose } from "./koala-gateway-purpose.js";
import { KOALA_JOHNNY_ANSWER_PURPOSE } from "./koala-johnny-model.js";

describe("koalaGatewayCallPurpose", () => {
  it("records a turn Johnny's message woke as «risposta a Johnny»", () => {
    expect(
      koalaGatewayCallPurpose(
        { usageOperationKind: "answer", koalaAnswerPurpose: KOALA_JOHNNY_ANSWER_PURPOSE },
        false,
      ),
    ).toBe("risposta a Johnny");
    expect(
      koalaGatewayCallPurpose({ koalaAnswerPurpose: KOALA_JOHNNY_ANSWER_PURPOSE }, false),
    ).toBe("risposta a Johnny");
  });

  it("keeps every other purpose as before", () => {
    expect(koalaGatewayCallPurpose({}, false)).toBe("answer");
    expect(koalaGatewayCallPurpose({}, true)).toBe("lettura immagini");
    expect(koalaGatewayCallPurpose({ gatewayPurpose: "riassunto" }, true)).toBe("riassunto");
    expect(
      koalaGatewayCallPurpose(
        { usageOperationKind: "subagent", koalaAnswerPurpose: KOALA_JOHNNY_ANSWER_PURPOSE },
        false,
      ),
    ).toBe("subagent");
    expect(
      koalaGatewayCallPurpose({ gatewayPurpose: "controllo", koalaAnswerPurpose: "x" }, false),
    ).toBe("controllo");
  });
});
