import { adminWrite } from "@/lib/admin-api";
import { requireAdmin } from "@/lib/auth";
import { createCollection, deleteCollection, updateCollection } from "@/lib/designs-admin";
import { readJsonBody } from "@/lib/security";
import { revalidateStore, syncStore } from "@/lib/store";

// Admin: design collections. POST creates, PATCH edits texts or order, DELETE removes an empty one.
async function handle(request, action, status = 200) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const body = await readJsonBody(request);
  if (!body) return Response.json({ error: "Neispravan zahtev." }, { status: 400 });
  return adminWrite(async () => {
    await syncStore({ fresh: true });
    const collection = await action(body);
    revalidateStore();
    return Response.json({ collection: collection ?? null }, { status });
  });
}

export const POST = (request) => handle(request, createCollection, 201);
export const PATCH = (request) => handle(request, updateCollection);
export const DELETE = (request) => handle(request, deleteCollection);
