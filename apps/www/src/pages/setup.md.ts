import type { APIRoute } from "astro";
import setup from "../../../../docs/koala/secondfire-setup.md?raw";
import { markdownResponse } from "../agent-content";

export const GET: APIRoute = ({ request }) => markdownResponse(setup, request.method);
