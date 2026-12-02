import { requireApiKey } from "@/lib/auth";
import { handle, json, readBody } from "@/lib/http";
import { getLead, updateLead } from "@/lib/leads-repo";
import { parseLeadId, validateLeadUpdate } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** GET /api/leads/:id — one lead with its notes, oldest note first. */
export const GET = handle(async (req: Request, ctx: Context) => {
  requireApiKey(req);
  const id = parseLeadId((await ctx.params).id);
  return json({ data: await getLead(id) });
});

/** PATCH /api/leads/:id — body: { status?, note?, author? } */
export const PATCH = handle(async (req: Request, ctx: Context) => {
  requireApiKey(req);
  const id = parseLeadId((await ctx.params).id);
  const update = validateLeadUpdate(await readBody(req));
  return json({ data: await updateLead(id, update) });
});
