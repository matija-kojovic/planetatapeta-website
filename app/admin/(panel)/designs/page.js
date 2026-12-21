import DesignsManager from "@/components/admin/DesignsManager";
import { CATEGORIES, DESIGN_CATEGORIES, designHref, getCollections, getDesigns } from "@/lib/catalog";
import { canWriteSupabase } from "@/lib/supabase";
import { syncStore } from "@/lib/store";

export const metadata = { title: "Dizajni" };

export default async function AdminDesignsPage() {
  const { source } = await syncStore({ fresh: true });
  const categories = DESIGN_CATEGORIES.map((slug) => {
    const category = CATEGORIES.find((c) => c.slug === slug);
    return {
      slug,
      label: category.label,
      collections: getCollections(slug, { withEmpty: true }).map((c) => ({
        slug: c.slug,
        label: c.label,
        singular: c.singular,
        description: c.description,
        designs: getDesigns(slug, c.slug).map((d) => ({
          id: d.id,
          name: d.name,
          src: d.src,
          width: d.width,
          height: d.height,
          color: d.color,
          recolorable: Boolean(d.recolorable),
          featured: Boolean(d.featured),
          href: designHref(d),
        })),
      })),
    };
  });

  return (
    <div className="max-w-6xl">
      <h1 className="t-section">Dizajni</h1>
      <p className="t-small measure mt-3 text-ink-2">
        Dodajte, premestite ili obrišite dizajne i kolekcije. Izmene se na sajtu vide odmah posle čuvanja.
      </p>
      {canWriteSupabase() && source === "supabase" ? (
        <DesignsManager categories={categories} />
      ) : (
        <p className="notice notice-error mt-8">
          {source === "json-fallback"
            ? "Baza trenutno nije dostupna, pa se prikazuje sačuvani katalog. Izmene nisu moguće dok se veza ne vrati."
            : "Upravljanje dizajnima radi samo sa Supabase bazom (SUPABASE_URL i SUPABASE_SECRET_KEY nisu podešeni na ovom serveru)."}
        </p>
      )}
    </div>
  );
}
