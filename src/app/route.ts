import { json } from "@/lib/http";

export const dynamic = "force-static";

/** GET / — a small pointer so a reviewer opening the base URL sees what's here. */
export function GET() {
  return json({
    name: "Leads API",
    docs: "https://github.com/PujaSridhar/leads-api#readme",
    endpoints: ["POST /api/leads", "GET /api/leads", "GET /api/leads/:id", "PATCH /api/leads/:id", "GET /api/health"],
    auth: "Send your API key in the x-api-key header.",
  });
}
