import { pilotTurn } from "@secondfire/secondfire/runtime";
import { agentCli } from "../../../cli-models/agent-clis.js";
import { modelAcceptsImageInput } from "../../../models/model-vision.js";
import { MODEL_CANNOT_SEE_MESSAGE } from "../../../models/model-vision.prompt.js";
import { CLAUDE_CODE_PROVIDER_ID } from "../../../providers/cli-model/claude-code/provider-id.js";
import type { RunContext } from "../../assembly/run-context.js";
import { refusal } from "../../turn/tool-refusal.js";
import { EXTERNAL_PROGRAM } from "./secondfire-engine.prompt.js";

/** A command-line program signed in on the server: it keeps prompts and pictures in its own files. */
export const externalProgram = (provider: string) =>
  provider === CLAUDE_CODE_PROVIDER_ID || agentCli(provider) !== undefined;

/** Why Freefall cannot use the model driving the turn. Ask before anyone approves its work. */
export function modelRefusal(ctx: RunContext) {
  const model = pilotTurn()?.model();
  if (model && externalProgram(model.provider))
    return refusal("model_is_external_program", EXTERNAL_PROGRAM);
  const sees = model
    ? modelAcceptsImageInput(model.provider, model.id, model.acceptsImages)
    : ctx.computer.modelSeesImages;
  if (!sees) return refusal("model_cannot_see_images", MODEL_CANNOT_SEE_MESSAGE);
}
