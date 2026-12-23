import { DESIGN_CATEGORIES } from "@/lib/catalog";
import { toCard } from "@/lib/design-list";
import { listDesigns } from "@/lib/designs";
import { PAGE_SIZE, cleanQuery, isSlug, searchWords } from "@/lib/search";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/security";

// GET /api/catalog?vrsta=&kolekcija=&pod=&q=&od= — one group of active designs, for
// the endless list (pod: a theme or a subcategory), the search field and the header search. There is no parameter for
// inactive designs: the database does not return them to this query at all.
export async function GET(request) {
  if (!rateLimit(`catalog:${clientIp(request)}`, { limit: 240, windowMs: 60_000 })) return tooManyRequests();

  const params = new URL(request.url).searchParams;
  const category = params.get("vrsta") || undefined;
  const collection = params.get("kolekcija") || undefined;
  const subcollection = params.get("pod") || undefined;
  const offset = Number(params.get("od") || 0);
  if (
    (category && !DESIGN_CATEGORIES.includes(category)) ||
    (collection && !isSlug(collection)) ||
    (subcollection && !isSlug(subcollection)) ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset > 100_000
  ) {
    return Response.json({ error: "Neispravan zahtev." }, { status: 400 });
  }

  const query = cleanQuery(params.get("q"));
  const words = searchWords(query);
  // Only punctuation: nothing can match.
  if (query && !words.length) return Response.json({ items: [], total: 0, more: false }, { headers: { "Cache-Control": "no-store" } });
  try {
    const result = await listDesigns({ category, collection, subcollection, words, offset, limit: PAGE_SIZE });
    return Response.json({ ...result, items: result.items.map(toCard) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Catalogue query failed:", error.message);
    return Response.json({ error: "Dizajni trenutno ne mogu da se učitaju." }, { status: 503 });
  }
}
