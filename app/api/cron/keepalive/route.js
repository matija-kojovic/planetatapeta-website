import crypto from "node:crypto";
import { isSupabaseConfigured, supabaseRead } from "@/lib/supabase";

// GET /api/cron/keepalive — called once a day by Vercel Cron (vercel.json).
// A free Supabase project is paused after a week without database activity;
// the storefront pages are cached, so visitors alone may not keep it awake.
// Vercel sends "Authorization: Bearer $CRON_SECRET"; anything else is refused.
export const dynamic = "force-dynamic";

function authorized(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(request.headers.get("authorization") || "");
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

export async function GET(request) {
  if (!authorized(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isSupabaseConfigured()) return Response.json({ ok: true, skipped: "Supabase is not configured" });

  const { error, count } = await supabaseRead().from("designs").select("id", { count: "exact", head: true });
  if (error) {
    console.error("Keepalive query failed:", error.message);
    return Response.json({ ok: false }, { status: 502 });
  }
  return Response.json({ ok: true, designs: count });
}
