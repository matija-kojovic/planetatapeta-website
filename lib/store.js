// The site's data in one snapshot: texts, price overrides, fixed-price products,
// collections and designs. It comes from Supabase when configured, otherwise
// from the JSON files in data/.
//
// Pages, layouts and API routes call `await syncStore()` before they read the
// catalogue, texts or prices. It loads the snapshot (cached, tag "store") and
// puts it into the modules that serve it synchronously: lib/catalog.js,
// lib/db.js and lib/pricing.js. Server code is bundled per route, so every
// entry point syncs its own copy, as syncPricing() did before.
//
// Admin writes call revalidateStore(), which expires the cache and every page.
import "server-only";
import fs from "node:fs";
import path from "node:path";
import { revalidatePath, revalidateTag, unstable_cache } from "next/cache";
import { jsonCatalog, setCatalog } from "./catalog.js";
import { setSiteData } from "./db.js";
import { applyPriceOverrides, validatePriceOverrides } from "./pricing.js";
import { isSupabaseConfigured, supabaseRead, unwrap } from "./supabase.js";

const DB_DIR = path.join(process.cwd(), "data", "database");

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(DB_DIR, file), "utf-8"));
  } catch (error) {
    if (error.code !== "ENOENT") console.error(`Could not read ${file}:`, error.message);
    return fallback;
  }
}

const asObject = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});

/** Snapshot from the JSON files in data/. */
export function loadJsonSnapshot() {
  const products = readJson("products.json", []);
  return {
    source: "json",
    content: asObject(readJson("content.json", {})),
    prices: asObject(readJson("prices.json", {})),
    products: Array.isArray(products) ? products : [],
    ...jsonCatalog(),
  };
}

const designFromRow = (row) => ({
  id: row.id,
  category: row.category,
  collection: row.collection,
  slug: row.slug,
  name: row.name,
  src: row.src,
  width: row.width,
  height: row.height,
  color: row.color,
  ...(row.category === "zidni-stikeri" ? { recolorable: row.recolorable } : {}),
  featured: row.featured,
  sort: row.sort,
  ...(row.storage_path ? { storagePath: row.storage_path } : {}),
});

/** Snapshot from Supabase. Throws if any query fails. */
export async function loadSupabaseSnapshot() {
  const db = supabaseRead();
  const [settings, collections, designs, products] = await Promise.all([
    db.from("settings").select("key, value").then((r) => unwrap(r, "read settings")),
    db.from("collections").select("category, slug, label, singular, description, sort").order("sort").then((r) => unwrap(r, "read collections")),
    db.from("designs").select("*").order("sort").order("name").then((r) => unwrap(r, "read designs")),
    db.from("products").select("id, data, sort").order("sort").order("created_at").then((r) => unwrap(r, "read products")),
  ]);
  const setting = (key) => asObject(settings.find((s) => s.key === key)?.value);
  return {
    source: "supabase",
    content: setting("content"),
    prices: setting("prices"),
    products: products.map((p) => ({ ...asObject(p.data), id: p.id })),
    collections,
    designs: designs.map(designFromRow),
  };
}

const cachedSupabaseSnapshot = unstable_cache(loadSupabaseSnapshot, ["store-v1"], { tags: ["store"], revalidate: 3600 });

/**
 * Loads the snapshot. fresh: skip the cache (admin pages, order validation).
 * If Supabase cannot be reached (for example a paused free project), the shop
 * keeps working from the JSON files in the repository.
 */
// After a failure, this server instance skips Supabase for a minute instead of waiting on every request.
const RETRY_AFTER_MS = 60_000;
let unavailableUntil = 0;

export async function loadSnapshot({ fresh = false } = {}) {
  if (!isSupabaseConfigured()) return loadJsonSnapshot();
  if (Date.now() < unavailableUntil) return { ...loadJsonSnapshot(), source: "json-fallback" };
  try {
    return await (fresh ? loadSupabaseSnapshot() : cachedSupabaseSnapshot());
  } catch (error) {
    unavailableUntil = Date.now() + RETRY_AFTER_MS;
    console.error("Supabase unavailable, using the JSON files for a minute:", error.message);
    return { ...loadJsonSnapshot(), source: "json-fallback" };
  }
}

/** Loads the snapshot into lib/catalog.js, lib/db.js and lib/pricing.js; returns it with the valid price overrides. */
export async function syncStore(options) {
  const snapshot = await loadSnapshot(options);
  setCatalog(snapshot);
  setSiteData(snapshot);
  const { values } = validatePriceOverrides(snapshot.prices);
  applyPriceOverrides(values);
  return { ...snapshot, prices: values };
}

/** After an admin write: drop the cached snapshot and regenerate every page on its next visit. */
export function revalidateStore() {
  revalidateTag("store", { expire: 0 });
  revalidatePath("/", "layout");
}
