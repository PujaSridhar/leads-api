import { requireApiKey } from "@/lib/auth";
import { encodeCursor } from "@/lib/cursor";
import { handle, json, readBody } from "@/lib/http";
import { createOrMergeLead, listLeads } from "@/lib/leads-repo";
import { parseListQuery, validateNewLead } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/leads
 * 201 with the new lead, or 200 with the existing lead when this phone number
 * is already on file (the repeat submission is merged in and noted).
 */
export const POST = handle(async (req: Request) => {
  requireApiKey(req);
  const input = validateNewLead(await readBody(req));
  const { lead, created } = await createOrMergeLead(input);
  return json(
    { data: lead, duplicate: !created },
    created ? 201 : 200,
    { location: `/api/leads/${lead.id}` },
  );
});

/** GET /api/leads?status=&source=&limit=&cursor= */
export const GET = handle(async (req: Request) => {
  requireApiKey(req);
  const query = parseListQuery(new URL(req.url).searchParams);
  const { leads, hasMore } = await listLeads(query);
  const last = leads.at(-1);
  return json({
    data: leads,
    page: {
      limit: query.limit,
      has_more: hasMore,
      next_cursor: hasMore && last ? encodeCursor(last.id) : null,
    },
  });
});
