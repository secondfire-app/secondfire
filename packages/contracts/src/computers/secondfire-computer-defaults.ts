import { oc } from "@orpc/contract";
import * as z from "zod";
import { ComputerModeSchema } from "./computer.js";

const scope = z.object({ scope: z.enum(["organization", "space"]) });
const setting = z.object({
  mode: ComputerModeSchema.nullable(),
  inheritedMode: ComputerModeSchema,
});

export type ComputerDefaultScope = z.infer<typeof scope>["scope"];
export type ComputerDefaultSetting = z.infer<typeof setting>;
export const COMPUTER_LIMIT_REACHED = "COMPUTER_LIMIT_REACHED";
export const GUEST_COMPUTER_CHOICE_FORBIDDEN = "GUEST_COMPUTER_CHOICE_FORBIDDEN";

export const secondfireComputerDefaultsRpc = {
  get: oc.input(scope).output(setting.nullable()),
  set: oc.input(scope.extend({ mode: ComputerModeSchema.nullable() })).output(setting),
};
