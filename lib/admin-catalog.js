// Categories with their collections, themes and subcategories, as the admin screens for designs show them.
import "server-only";
import { CATEGORIES, DESIGN_CATEGORIES, getCollections } from "./catalog.js";

/** After syncStore({ fresh: true }). Counts are of active designs. */
export const adminCategories = () =>
  DESIGN_CATEGORIES.map((slug) => ({
    slug,
    label: CATEGORIES.find((c) => c.slug === slug).label,
    collections: getCollections(slug, { withEmpty: true }).map((c) => ({
      slug: c.slug,
      label: c.label,
      singular: c.singular,
      description: c.description,
      count: c.count,
      subcollections: c.subcollections.map(({ slug, label, count, parent }) => ({ slug, label, count, parent })),
    })),
  }));

/** Why designs cannot be edited now, or null. source: from syncStore. */
export const readOnlyReason = (source, writable) =>
  writable && source === "supabase"
    ? null
    : source === "json-fallback"
      ? "Baza trenutno nije dostupna. Izmene nisu moguće dok se veza ne vrati."
      : "Upravljanje dizajnima radi samo sa Supabase bazom (SUPABASE_URL i SUPABASE_SECRET_KEY nisu podešeni na ovom serveru).";
