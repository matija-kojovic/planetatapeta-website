import { adminWrite, syncForWrite } from "@/lib/admin-api";
import { requireAdmin } from "@/lib/auth";
import { createSubcollection, deleteSubcollection, updateSubcollection } from "@/lib/designs-admin";
import { readJsonBody } from "@/lib/security";
import { revalidateStore } from "@/lib/store";

// Admin: themes of a collection and their subcategories (parent: the theme).
// POST creates, PATCH renames or moves a subcategory to another theme, DELETE removes an empty one.
async function handle(request, action, status = 200) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const body = await readJsonBody(request);
  if (!body) return Response.json({ error: "Neispravan zahtev." }, { status: 400 });
  return adminWrite(async () => {
    await syncForWrite();
    const collection = await action(body);
    revalidateStore();
    return Response.json({ collection: collection ?? null }, { status });
  });
}

export const POST = (request) => handle(request, createSubcollection, 201);
export const PATCH = (request) => handle(request, updateSubcollection);
export const DELETE = (request) => handle(request, deleteSubcollection);
