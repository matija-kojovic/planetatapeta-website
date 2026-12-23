import { adminWrite } from "@/lib/admin-api";
import { requireAdmin } from "@/lib/auth";
import { setDesignsActive } from "@/lib/designs-admin";
import { readJsonBody } from "@/lib/security";
import { revalidateStore } from "@/lib/store";

// POST { active, items: [{ id, v }] } — shows or hides exactly these designs.
// Answers with what was saved and, for each design left alone, the reason.
export async function POST(request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const body = await readJsonBody(request, 1_000_000);
  if (!body) return Response.json({ error: "Neispravan zahtev." }, { status: 400 });
  return adminWrite(async () => {
    const result = await setDesignsActive(body);
    if (result.done.length) revalidateStore();
    return Response.json(result);
  });
}
