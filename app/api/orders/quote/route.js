import { orderableDesigns } from "@/lib/designs";
import { buildOrder, orderedDesignIds, toQuote } from "@/lib/orders";
import { syncStore } from "@/lib/store";
import { clientIp, rateLimit, readJsonBody, tooManyRequests } from "@/lib/security";

// POST /api/orders/quote — prices the cart on the server without placing an order,
// so checkout shows exactly the amounts the order will be created with.
export async function POST(request) {
  if (!rateLimit(`quote:${clientIp(request)}`, { limit: 60, windowMs: 60_000 })) return tooManyRequests();
  const body = await readJsonBody(request, 100_000);
  if (!body) return Response.json({ error: "Neispravan zahtev." }, { status: 400 });

  await syncStore();
  let designs;
  try {
    designs = await orderableDesigns(orderedDesignIds(body));
  } catch (error) {
    console.error("Cart could not be checked:", error.message);
    return Response.json({ error: "Dostupnost proizvoda trenutno ne možemo da proverimo. Korpa je sačuvana, pokušajte ponovo za nekoliko minuta." }, { status: 503 });
  }
  return Response.json(toQuote(buildOrder(body, undefined, designs)), { headers: { "Cache-Control": "no-store" } });
}
