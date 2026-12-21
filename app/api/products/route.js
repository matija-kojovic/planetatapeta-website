import crypto from "node:crypto";
import { requireAdmin } from "@/lib/auth";
import { getProducts, saveProducts, StorageUnavailableError } from "@/lib/db";
import { CATEGORY_SLUGS } from "@/lib/orders";
import { readJsonBody } from "@/lib/security";
import { revalidateStore, syncStore } from "@/lib/store";
import { validateProduct } from "@/lib/validation";

// Fixed-price products managed in the admin. Configurable products (wallpaper,
// stickers, sticker printing) are priced by lib/pricing.js.

export async function GET() {
  await syncStore();
  return Response.json(getProducts());
}

async function persist(products) {
  try {
    await saveProducts(products);
    revalidateStore();
    return null;
  } catch (error) {
    if (error instanceof StorageUnavailableError) {
      return Response.json({ error: "Izmene nisu moguće: skladište na ovom serveru je samo za čitanje." }, { status: 503 });
    }
    throw error;
  }
}

export async function POST(request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const body = await readJsonBody(request);
  if (!body) return Response.json({ error: "Neispravan zahtev." }, { status: 400 });

  const { ok, errors, values } = validateProduct(body, CATEGORY_SLUGS);
  if (!ok) return Response.json({ error: "Proverite podatke proizvoda.", fieldErrors: errors }, { status: 400 });

  const product = { id: `p-${crypto.randomBytes(4).toString("hex")}`, ...values };
  await syncStore({ fresh: true });
  return (await persist([...getProducts(), product])) || Response.json({ product }, { status: 201 });
}

export async function PUT(request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const body = await readJsonBody(request);
  if (!body || typeof body.id !== "string") return Response.json({ error: "ID proizvoda je obavezan." }, { status: 400 });

  await syncStore({ fresh: true });
  const products = getProducts();
  const index = products.findIndex((p) => p.id === body.id);
  if (index === -1) return Response.json({ error: "Proizvod nije pronađen." }, { status: 404 });

  const { ok, errors, values } = validateProduct(body, CATEGORY_SLUGS);
  if (!ok) return Response.json({ error: "Proverite podatke proizvoda.", fieldErrors: errors }, { status: 400 });

  products[index] = { id: body.id, ...values };
  return (await persist(products)) || Response.json({ product: products[index] });
}

export async function DELETE(request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const id = new URL(request.url).searchParams.get("id");
  await syncStore({ fresh: true });
  const products = getProducts();
  const remaining = products.filter((p) => p.id !== id);
  if (!id || remaining.length === products.length) return Response.json({ error: "Proizvod nije pronađen." }, { status: 404 });
  return (await persist(remaining)) || Response.json({ ok: true });
}
