import { requireAdmin } from "@/lib/auth";
import { ORDER_STATUSES, createOrder, getOrders, updateOrderStatus, StorageUnavailableError } from "@/lib/db";
import { sendOrderConfirmation, sendOrderEmail } from "@/lib/mail";
import { orderableDesigns } from "@/lib/designs";
import { buildOrder, orderedDesignIds, toQuote } from "@/lib/orders";
import { confirmationKey, priceSummary } from "@/lib/order-summary";
import { clientIp, rateLimit, readJsonBody, tooManyRequests } from "@/lib/security";
import { syncStore } from "@/lib/store";
import { isSupabaseConfigured } from "@/lib/supabase";
import { validateCustomer } from "@/lib/validation";

const UNAVAILABLE = "Porudžbinu trenutno ne možemo da primimo. Korpa je sačuvana: pokušajte ponovo za nekoliko minuta ili nas pozovite.";

// GET /api/orders — admin only. Customer data is never public.
export async function GET(request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  return Response.json(await getOrders(), { headers: { "Cache-Control": "no-store" } });
}

// POST /api/orders — places an order. Prices are recalculated here; client totals are ignored.
// The customer confirms the calculation they saw (`confirmation` from the quote). If a price or a
// service differs now, nothing is saved: 409 returns the new calculation to confirm.
export async function POST(request) {
  if (!rateLimit(`order:${clientIp(request)}`, { limit: 5, windowMs: 10 * 60_000 })) return tooManyRequests();

  const body = await readJsonBody(request, 100_000);
  if (!body) return Response.json({ error: "Neispravan zahtev." }, { status: 400 });
  if (body.website) return Response.json({ error: "Neispravan zahtev." }, { status: 400 }); // honeypot

  // A checkout page opened before confirmations existed: its customer never confirmed a calculation.
  if (typeof body.confirmation !== "string") {
    return Response.json(
      { error: "Porudžbina nije poslata, jer je ova stranica zastarela. Osvežite je, proverite iznos i pošaljite porudžbinu ponovo. Proizvodi ostaju u korpi." },
      { status: 409 }
    );
  }

  // Fresh data: an order must be priced with the current prices and designs, never a cached copy.
  // If the database does not answer, prices and availability cannot be checked and the order is not taken.
  const { source } = await syncStore({ fresh: true });
  if (source === "json-fallback") return Response.json({ error: UNAVAILABLE }, { status: 503 });
  let designs;
  try {
    designs = await orderableDesigns(orderedDesignIds(body));
  } catch (error) {
    console.error("Order could not be checked:", error.message);
    return Response.json({ error: UNAVAILABLE }, { status: 503 });
  }
  const customer = validateCustomer(body.customer);
  const cart = buildOrder(body, customer.values, designs);
  if (!customer.ok || !cart.ok || Object.keys(cart.serviceErrors).length) {
    return Response.json(
      { error: cart.errors.find((e) => e.code === "unavailable")?.message || "Proverite podatke porudžbine.", fieldErrors: { ...customer.errors, ...cart.serviceErrors }, itemErrors: cart.errors },
      { status: 400 }
    );
  }

  if (body.confirmation !== confirmationKey(cart)) {
    return Response.json(
      { error: "Obračun je promenjen i porudžbina nije poslata. Osvežite stranicu, proverite novi iznos i potvrdite ponovo.", quote: toQuote(cart) },
      { status: 409 }
    );
  }

  try {
    const { order, persisted } = await createOrder({ customer: customer.values, items: cart.items, services: cart.services, total: cart.total });
    // With a database, an order that was not saved is not accepted.
    if (!persisted && isSupabaseConfigured()) return Response.json({ error: UNAVAILABLE }, { status: 503 });
    const emailed = await sendOrderEmail(order);
    if (!persisted && !emailed) {
      console.error(`Order ${order.id} could not be stored or e-mailed.`);
      return Response.json(
        { error: "Porudžbinu trenutno ne možemo da primimo. Pozovite nas ili nam pišite e-poštom, pa ćemo je evidentirati ručno." },
        { status: 503 }
      );
    }
    // The customer's confirmation is a courtesy: the order stands even if it is not delivered.
    await sendOrderConfirmation(order);
    return Response.json({ order: { id: order.id, total: order.total, createdAt: order.createdAt, summary: priceSummary(order) } }, { status: 201 });
  } catch (error) {
    console.error("Order processing error:", error);
    return Response.json({ error: "Porudžbina nije sačuvana. Pokušajte ponovo." }, { status: 500 });
  }
}

// PATCH /api/orders — admin: { id, status }
export async function PATCH(request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const body = await readJsonBody(request);
  if (!body || typeof body.id !== "string" || !ORDER_STATUSES.includes(body.status)) {
    return Response.json({ error: "Neispravan status." }, { status: 400 });
  }
  try {
    const order = await updateOrderStatus(body.id, body.status);
    if (!order) return Response.json({ error: "Porudžbina nije pronađena." }, { status: 404 });
    return Response.json({ order: { id: order.id, status: order.status } });
  } catch (error) {
    if (error instanceof StorageUnavailableError) {
      return Response.json({ error: "Izmene nisu moguće: skladište na ovom serveru je samo za čitanje." }, { status: 503 });
    }
    throw error;
  }
}
