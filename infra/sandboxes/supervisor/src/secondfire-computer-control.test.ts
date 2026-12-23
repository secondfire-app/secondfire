import type Docker from "dockerode";
import { expect, it } from "vitest";
import {
  computerControlCredentials,
  readComputerControlToken,
} from "./secondfire-computer-control.js";

const NEW = "secondfire.desktop.control-token";
const FORMER = "koala.desktop.control-token";
const read = (Labels?: Record<string, string>) =>
  readComputerControlToken({ Config: { Labels } } as Docker.ContainerInspectInfo);

it("writes the token under both labels, so either supervisor release can read it", () => {
  expect(computerControlCredentials("fixture").labels).toEqual({
    [NEW]: "fixture",
    [FORMER]: "fixture",
  });
});

it("reads computers from either release", () => {
  expect(read({ [NEW]: "fixture" })).toBe("fixture");
  expect(read({ [FORMER]: "fixture" })).toBe("fixture");
  expect(read({ [NEW]: "fixture", [FORMER]: "fixture" })).toBe("fixture");
  expect(read({})).toBeUndefined();
  expect(read()).toBeUndefined();
});

it.each([
  ["fixture", "other"],
  ["fixture", ""],
  ["", "fixture"],
])("refuses a computer whose labels disagree (%j, %j)", (token, former) => {
  expect(() => read({ [NEW]: token, [FORMER]: former })).toThrow("do not match");
});
