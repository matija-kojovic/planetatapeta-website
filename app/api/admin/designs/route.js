import { adminWrite } from "@/lib/admin-api";
import { requireAdmin } from "@/lib/auth";
import { AdminInputError, createDesign, deleteDesign, reorderDesigns, updateDesign } from "@/lib/designs-admin";
import { sniffImage } from "@/lib/images";
import { readJsonBody } from "@/lib/security";
import { revalidateStore, syncStore } from "@/lib/store";

// Admin: designs. Every handler loads fresh data first, so checks (free slug,
// existing collection) see the database as it is now.
// Vercel caps a request body at about 4.5 MB; the admin page shrinks images in
// the browser before uploading, so this limit is rarely reached.
const MAX_BYTES = 4 * 1024 * 1024;

// POST multipart: file, category, collection, name (optional)
export async function POST(request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  if (Number(request.headers.get("content-length") || 0) > MAX_BYTES + 64 * 1024) {
    return Response.json({ error: "Slika je veća od 4 MB." }, { status: 413 });
  }
  let form;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "Neispravan zahtev." }, { status: 400 });
  }
  const file = form.get("file");
  if (!file || typeof file.arrayBuffer !== "function") return Response.json({ error: "Izaberite sliku." }, { status: 400 });
  if (file.size > MAX_BYTES) return Response.json({ error: "Slika je veća od 4 MB." }, { status: 413 });
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!sniffImage(bytes)) return Response.json({ error: "Dozvoljene su samo JPG, PNG i WebP slike." }, { status: 415 });

  return adminWrite(async () => {
    await syncStore({ fresh: true });
    const design = await createDesign({
      category: String(form.get("category") || ""),
      collection: String(form.get("collection") || ""),
      name: String(form.get("name") || ""),
      bytes,
    });
    revalidateStore();
    return Response.json({ design }, { status: 201 });
  });
}

// PATCH { id, name?, collection?, recolorable?, featured? } or { reorder: { category, collection, ids } }
export async function PATCH(request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const body = await readJsonBody(request);
  if (!body) return Response.json({ error: "Neispravan zahtev." }, { status: 400 });

  return adminWrite(async () => {
    await syncStore({ fresh: true });
    if (body.reorder) {
      await reorderDesigns(body.reorder);
      revalidateStore();
      return Response.json({ ok: true });
    }
    if (typeof body.id !== "string") throw new AdminInputError("ID dizajna je obavezan.");
    const design = await updateDesign(body);
    revalidateStore();
    return Response.json({ design });
  });
}

// DELETE ?id=
export async function DELETE(request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const id = new URL(request.url).searchParams.get("id") || "";

  return adminWrite(async () => {
    await syncStore({ fresh: true });
    await deleteDesign({ id });
    revalidateStore();
    return Response.json({ ok: true });
  });
}
