import { adminWrite, syncForWrite } from "@/lib/admin-api";
import { requireAdmin } from "@/lib/auth";
import { AdminInputError, adminDesignIds, archiveDesign, createDesign, deleteDesign, moveDesign, readAdminFilter, replaceDesignImage, updateDesign } from "@/lib/designs-admin";
import { sniffImage } from "@/lib/images";
import { readJsonBody } from "@/lib/security";
import { revalidateStore } from "@/lib/store";

// Admin: designs. Every handler checks the session and loads fresh collections first.
// Vercel caps a request body at about 4.5 MB; the admin page shrinks images in
// the browser before uploading, so this limit is rarely reached.
const MAX_BYTES = 4 * 1024 * 1024;

const refuse = (error, status) => Response.json({ error }, { status });

/** Reads a multipart form with an image: { form, bytes }, or { denied }. */
async function readUpload(request) {
  if (Number(request.headers.get("content-length") || 0) > MAX_BYTES + 64 * 1024) return { denied: refuse("Slika je veća od 4 MB.", 413) };
  let form;
  try {
    form = await request.formData();
  } catch {
    return { denied: refuse("Neispravan zahtev.", 400) };
  }
  const file = form.get("file");
  if (!file || typeof file.arrayBuffer !== "function") return { denied: refuse("Izaberite sliku.", 400) };
  if (file.size > MAX_BYTES) return { denied: refuse("Slika je veća od 4 MB.", 413) };
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!sniffImage(bytes)) return { denied: refuse("Dozvoljene su samo JPG, PNG i WebP slike.", 415) };
  return { form, bytes };
}

const text = (form, name) => String(form.get(name) || "");

// GET ?q=&vrsta=&kategorija=&potkategorija=&status=&upozorenja= — ids of every design matching the filter
export async function GET(request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const filter = readAdminFilter(Object.fromEntries(new URL(request.url).searchParams));
  return adminWrite(async () => Response.json({ items: await adminDesignIds(filter) }, { headers: { "Cache-Control": "no-store" } }));
}

// POST multipart: file, category, collection, subcollection, name, alt, tags, recolorable. The design starts inactive.
export async function POST(request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const upload = await readUpload(request);
  if (upload.denied) return upload.denied;
  const { form, bytes } = upload;
  return adminWrite(async () => {
    await syncForWrite();
    const design = await createDesign({
      category: text(form, "category"),
      collection: text(form, "collection"),
      subcollection: text(form, "subcollection"),
      name: text(form, "name"),
      alt: text(form, "alt"),
      tags: text(form, "tags"),
      recolorable: text(form, "recolorable") === "1",
      bytes,
    });
    revalidateStore();
    return Response.json({ design }, { status: 201 });
  });
}

// PUT multipart: file, id, version, recolorable — a new picture for the same design
export async function PUT(request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const upload = await readUpload(request);
  if (upload.denied) return upload.denied;
  const { form, bytes } = upload;
  return adminWrite(async () => {
    const design = await replaceDesignImage({ id: text(form, "id"), version: text(form, "version"), recolorable: text(form, "recolorable") === "1", bytes });
    revalidateStore();
    return Response.json({ design });
  });
}

// PATCH { id, version, name?, alt?, tags?, synonyms?, collection?, subcollection?, recolorable?, featured? }
//       { id, version, archived } or { id, move: 1 | -1 }
export async function PATCH(request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const body = await readJsonBody(request);
  if (!body) return refuse("Neispravan zahtev.", 400);

  return adminWrite(async () => {
    if (typeof body.id !== "string") throw new AdminInputError("ID dizajna je obavezan.");
    await syncForWrite();
    let design = null;
    if (body.move !== undefined) await moveDesign({ id: body.id, delta: body.move });
    else if (typeof body.archived === "boolean") design = await archiveDesign(body);
    else design = await updateDesign(body);
    revalidateStore();
    return Response.json({ design });
  });
}

// DELETE ?id= — for good; refused when an order contains the design
export async function DELETE(request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const id = new URL(request.url).searchParams.get("id") || "";
  return adminWrite(async () => {
    await deleteDesign({ id });
    revalidateStore();
    return Response.json({ ok: true });
  });
}
