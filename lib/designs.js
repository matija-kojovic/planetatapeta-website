// Public reads of designs: always active ones only, a group at a time.
//
// With Supabase the queries use the publishable key, so the database itself hides
// inactive and archived designs. Results are cached under the tag "store" and
// expire with every admin edit (revalidateStore); free-text searches are not cached.
// If the database cannot be reached these functions throw: the JSON catalogue
// would bring back designs that were deactivated.
import "server-only";
import { unstable_cache } from "next/cache.js";
import { CATEGORY_COVER_IDS, HERO_DESIGN_ID, JSON_DESIGNS, getJsonDesign, searchJsonDesigns } from "./catalog.js";
import { PAGE_SIZE } from "./search.js";
import { isSupabaseConfigured, supabaseRead, unwrap } from "./supabase.js";

const COLUMNS = "id, category, collection, subcollection, name, alt, url_path, src, thumb_src, width, height, color, recolorable, featured";

/** Database row → what pages use. thumb is set for images in Storage, which are served as they are. */
export const designFromRow = ({ url_path, thumb_src, ...row }) => ({ ...row, path: url_path, thumb: thumb_src || null });

const cached = (load, key) => unstable_cache(load, [`designs-v1-${key}`], { tags: ["store"], revalidate: 3600 });
const usesJson = () => !isSupabaseConfigured();

async function queryDesigns({ category = null, collection = null, subcollection = null, words = [], limit = PAGE_SIZE, offset = 0 }) {
  const { items, total } = unwrap(
    await supabaseRead().rpc("catalog_designs", {
      p_category: category,
      p_collection: collection,
      p_subcollection: subcollection,
      p_words: words,
      p_limit: limit,
      p_offset: offset,
    }),
    "list designs",
  );
  return { items: items.map(designFromRow), total };
}
const cachedQuery = cached(queryDesigns, "list");

/** One group of designs: { items, total, more }. */
export async function listDesigns({ category, collection, subcollection, words = [], limit = PAGE_SIZE, offset = 0 } = {}) {
  const query = { category, collection, subcollection, words, limit, offset };
  const { items, total } = usesJson() ? searchJsonDesigns(query) : await (words.length ? queryDesigns(query) : cachedQuery(query));
  return { items, total, more: offset + items.length < total };
}

const readOne = async (column, value) => {
  const rows = unwrap(await supabaseRead().from("designs").select(COLUMNS).eq(column, value).limit(1), "read design");
  return rows[0] ? designFromRow(rows[0]) : null;
};
const cachedOne = cached(readOne, "one");

export const designByPath = async (path) => (usesJson() ? JSON_DESIGNS.find((d) => d.path === path) || null : cachedOne("url_path", path));

export const designById = async (id) => (usesJson() ? getJsonDesign(id) : cachedOne("id", id));

const LEGACY_IMAGE = /^\/(tapete|stikeri)\/[A-Za-z0-9/-]+\.webp$/;

/** The design with this picture from public/ (old product links), or null. */
export async function designByImage(src) {
  if (!LEGACY_IMAGE.test(src)) return null;
  if (usesJson()) return JSON_DESIGNS.find((d) => d.src.split("?")[0] === src) || null;
  // The address carries a ?v= content version.
  const rows = unwrap(await supabaseRead().from("designs").select(COLUMNS).like("src", `${src}?v=%`).limit(1), "read design by image");
  return rows[0] ? designFromRow(rows[0]) : null;
}

/**
 * Active designs of a cart, straight from the database: Map of id → design.
 * A design that is missing here cannot be ordered.
 */
export async function orderableDesigns(ids) {
  const wanted = [...new Set(ids.filter((id) => typeof id === "string" && id.length <= 200))];
  if (!wanted.length) return new Map();
  if (usesJson()) return new Map(wanted.map((id) => [id, getJsonDesign(id)]).filter(([, d]) => d));
  const rows = unwrap(await supabaseRead().from("designs").select(COLUMNS).in("id", wanted), "read ordered designs");
  return new Map(rows.map((row) => [row.id, designFromRow(row)]));
}

const queryRelated = async (id) => unwrap(await supabaseRead().rpc("catalog_related", { p_id: id, p_limit: 4 }), "read related designs").map(designFromRow);
const cachedRelated = cached(queryRelated, "related");

/** The next four designs of the same collection. */
export async function relatedDesigns(design) {
  if (!usesJson()) return cachedRelated(design.id);
  const siblings = JSON_DESIGNS.filter((d) => d.category === design.category && d.collection === design.collection);
  const index = siblings.findIndex((d) => d.id === design.id);
  return [...siblings.slice(index + 1), ...siblings.slice(0, index)].slice(0, 4);
}

const queryFeatured = async () =>
  unwrap(await supabaseRead().from("designs").select(COLUMNS).eq("featured", true).order("category").order("sort").order("id").limit(PAGE_SIZE), "read featured designs").map(designFromRow);
const cachedFeatured = cached(queryFeatured, "featured");

/** Designs marked "istaknuto" in the admin, for the homepage. */
export const featuredDesigns = async () => (usesJson() ? JSON_DESIGNS.filter((d) => d.featured) : cachedFeatured());

/** Picture of a category or collection: the usual design, else its first active one, else null. */
export async function coverDesign(category, collection) {
  const usual = !collection && CATEGORY_COVER_IDS[category] ? await designById(CATEGORY_COVER_IDS[category]) : null;
  return usual || (await listDesigns({ category, collection, limit: 1 })).items[0] || null;
}

/** Large homepage image: the usual one, else any active wallpaper, else null. */
export const heroDesign = async () => (await designById(HERO_DESIGN_ID)) || (await coverDesign("tapete"));

const queryPaths = async () => unwrap(await supabaseRead().rpc("catalog_paths"), "read design addresses");
const cachedPaths = cached(queryPaths, "paths");

/** Addresses of all active designs, for the sitemap. */
export const designPaths = async () => (usesJson() ? JSON_DESIGNS.map((d) => d.path) : cachedPaths());
