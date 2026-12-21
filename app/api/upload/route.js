import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { adminWrite } from "@/lib/admin-api";
import { requireAdmin } from "@/lib/auth";
import { storeImage } from "@/lib/designs-admin";
import { sniffImage } from "@/lib/images";
import { isSupabaseConfigured } from "@/lib/supabase";
import { UPLOAD_DIR } from "@/lib/uploads";

// Vercel caps a request body at about 4.5 MB.
const MAX_BYTES = 4 * 1024 * 1024;

// POST /api/upload — admin only. Product images: JPG, PNG or WebP up to 4 MB.
// With Supabase they go to Storage (as WebP); otherwise to public/uploads on disk.
export async function POST(request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;

  if (Number(request.headers.get("content-length") || 0) > MAX_BYTES + 64 * 1024) {
    return Response.json({ error: "Slika je veća od 4 MB." }, { status: 413 });
  }

  let file;
  try {
    file = (await request.formData()).get("file");
  } catch {
    return Response.json({ error: "Neispravan zahtev." }, { status: 400 });
  }
  if (!file || typeof file.arrayBuffer !== "function") return Response.json({ error: "Izaberite sliku." }, { status: 400 });
  if (file.size > MAX_BYTES) return Response.json({ error: "Slika je veća od 4 MB." }, { status: 413 });

  const bytes = new Uint8Array(await file.arrayBuffer());
  const extension = sniffImage(bytes);
  if (!extension) return Response.json({ error: "Dozvoljene su samo JPG, PNG i WebP slike." }, { status: 415 });

  if (isSupabaseConfigured()) {
    return adminWrite(async () => {
      const image = await storeImage(Buffer.from(bytes), "products");
      return Response.json({ url: image.src }, { status: 201 });
    });
  }

  const name = `${crypto.randomBytes(12).toString("hex")}.${extension}`;
  try {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    fs.writeFileSync(path.join(UPLOAD_DIR, name), bytes);
  } catch (error) {
    console.error("Upload could not be stored:", error.code || error.message);
    return Response.json({ error: "Otpremanje nije moguće: skladište na ovom serveru je samo za čitanje." }, { status: 503 });
  }
  return Response.json({ url: `/uploads/${name}` }, { status: 201 });
}
