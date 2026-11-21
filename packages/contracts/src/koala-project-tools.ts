import * as z from "zod";

/**
 * Koala fork, progetti (21/11/2026), approved by the owner: on the person's explicit request an
 * agent creates a project, changes its stage, due date or people, or moves its chat into one.
 */
export const KOALA_PROJECT_CREATE_TOOL = "create_project";
export const KOALA_PROJECT_UPDATE_TOOL = "update_project";
export const KOALA_PROJECT_MOVE_CHAT_TOOL = "move_chat_to_project";

const Name = z.string().trim().min(1).max(200);
const Names = z.array(Name).max(20);
const Stage = z.enum(["todo", "in_progress", "done"]);
/** YYYY-MM-DD; an empty string clears the due date. */
const DueDate = z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal("")]);

export const KoalaProjectCreateInputSchema = z.object({
  name: Name,
  client: Name.optional(),
  stage: Stage.optional(),
  due_date: DueDate.optional(),
  people: Names.optional(),
  agents: Names.optional(),
  teams: Names.optional(),
});
export const KoalaProjectUpdateInputSchema = z.object({
  project: Name,
  name: Name.optional(),
  stage: Stage.optional(),
  due_date: DueDate.optional(),
  add_people: Names.optional(),
  remove_people: Names.optional(),
  add_agents: Names.optional(),
  remove_agents: Names.optional(),
  add_teams: Names.optional(),
  remove_teams: Names.optional(),
});
export const KoalaProjectMoveChatInputSchema = z
  .object({ project: Name.optional(), out_of_projects: z.boolean().optional() })
  .refine((value) => Boolean(value.project) !== Boolean(value.out_of_projects), {
    message: "Pass project or out_of_projects",
  });
