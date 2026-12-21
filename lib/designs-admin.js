// Admin writes for collections and designs. Supabase only: the JSON catalogue
// (data/designs.json) is built from the image folders by `npm run catalog`.
import "server-only";
import crypto from "node:crypto";
import { DESIGN_CATEGORIES, getCollection, getCollections, getDesign, getDesigns } from "./catalog.js";
import { StorageUnavailableError } from "./db.js";
import { isSingleColour, prepareImage } from "./images.js";
import { STORAGE_BUCKET, canWriteSupabase, supabaseAdmin, unwrap } from "./supabase.js";

export class AdminInputError extends Error {}

function db() {
  if (!canWriteSupabase()) throw new StorageUnavailableError(new Error("Supabase is not configured"));
  return supabaseAdmin();
}

const SERBIAN = { č: "c", ć: "c", ž: "z", š: "s", đ: "dj", Č: "c", Ć: "c", Ž: "z", Š: "s", Đ: "dj" };

/** "Dečiji stiker 07" → "deciji-stiker-07" */
export function slugify(text) {
  return String(text)
    .replace(/[čćžšđČĆŽŠĐ]/g, (ch) => SERBIAN[ch])
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

const cleanText = (value, max) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "");

function requireCategory(category) {
  if (!DESIGN_CATEGORIES.includes(category)) throw new AdminInputError("Nepoznata kategorija.");
}

function requireCollection(category, slug) {
  requireCategory(category);
  const collection = getCollection(category, slug, { withEmpty: true });
  if (!collection) throw new AdminInputError("Kolekcija ne postoji.");
  return collection;
}

/** A slug not yet used in the collection: base, base-2, base-3, ... */
function freeSlug(category, collection, base, exceptId) {
  const taken = new Set(getDesigns(category, collection).filter((d) => d.id !== exceptId).map((d) => d.slug));
  let slug = base || "dizajn";
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  return slug;
}

const nextSort = (category, collection) => Math.max(0, ...getDesigns(category, collection).map((d) => d.sort ?? 0)) + 1;

// ── Collections ──────────────────────────────────────────────────────────────

export async function createCollection({ category, label, singular, description }) {
  requireCategory(category);
  label = cleanText(label, 80);
  singular = cleanText(singular, 80) || label;
  description = cleanText(description, 500);
  if (!label) throw new AdminInputError("Unesite naziv kolekcije.");
  const slug = slugify(label);
  if (!slug) throw new AdminInputError("Naziv mora sadržati bar jedno slovo ili broj.");
  const sameName = (c) => c.slug === slug || c.label.toLocaleLowerCase("sr") === label.toLocaleLowerCase("sr");
  if (getCollections(category, { withEmpty: true }).some(sameName)) throw new AdminInputError("Kolekcija sa tim nazivom već postoji.");
  const sort = Math.max(0, ...getCollections(category, { withEmpty: true }).map((c) => c.sort ?? 0)) + 1;
  const row = { category, slug, label, singular, description, sort };
  unwrap(await db().from("collections").insert(row), "create collection");
  return row;
}

/** Updates texts or order. The slug (and so the URL) stays as it was. */
export async function updateCollection({ category, slug, label, singular, description, sort }) {
  const current = requireCollection(category, slug);
  const patch = {};
  if (label !== undefined) patch.label = cleanText(label, 80) || current.label;
  if (singular !== undefined) patch.singular = cleanText(singular, 80) || current.singular;
  if (description !== undefined) patch.description = cleanText(description, 500);
  if (sort !== undefined && Number.isInteger(sort)) patch.sort = sort;
  unwrap(await db().from("collections").update(patch).eq("category", category).eq("slug", slug), "update collection");
  return { ...current, ...patch };
}

export async function deleteCollection({ category, slug }) {
  requireCollection(category, slug);
  if (getDesigns(category, slug).length) throw new AdminInputError("Kolekcija nije prazna: prvo premestite ili obrišite njene dizajne.");
  unwrap(await db().from("collections").delete().eq("category", category).eq("slug", slug), "delete collection");
}

// ── Designs ──────────────────────────────────────────────────────────────────

const publicUrl = (storagePath) => `${process.env.SUPABASE_URL}/storage/v1/object/public/${STORAGE_BUCKET}/${storagePath}`;

/** Uploads an image to Storage as WebP; returns the stored facts. */
export async function storeImage(bytes, folder) {
  let image;
  try {
    image = await prepareImage(bytes);
  } catch {
    throw new AdminInputError("Slika ne može da se pročita. Pokušajte sa JPG, PNG ili WebP fajlom.");
  }
  const storagePath = `${folder}/${crypto.randomBytes(8).toString("hex")}.webp`;
  unwrap(
    await db().storage.from(STORAGE_BUCKET).upload(storagePath, image.buffer, { contentType: "image/webp", cacheControl: "31536000", upsert: false }),
    "upload image",
  );
  return { ...image, storagePath, src: publicUrl(storagePath) };
}

export async function removeImage(storagePath) {
  if (!storagePath) return;
  const { error } = await db().storage.from(STORAGE_BUCKET).remove([storagePath]);
  if (error) console.error("Image could not be removed from Storage:", storagePath, error.message);
}

/** Adds a design from an uploaded image. name is optional: "Cvetna tapeta 24" by default. */
export async function createDesign({ category, collection, name, bytes }) {
  const target = requireCollection(category, collection);
  const sort = nextSort(category, collection);
  name = cleanText(name, 120) || `${target.singular} ${String(sort).padStart(2, "0")}`;
  const slug = freeSlug(category, collection, slugify(name));

  const image = await storeImage(bytes, `designs/${category}`);
  const row = {
    id: `${category}/${collection}/${slug}`,
    category,
    collection,
    slug,
    name,
    src: image.src,
    storage_path: image.storagePath,
    width: image.width,
    height: image.height,
    color: image.color,
    recolorable: category === "zidni-stikeri" ? await isSingleColour(image.buffer) : false,
    featured: false,
    sort,
  };
  // The id is opaque; if an old design (deleted, or moved away) used it, pick another.
  if (getDesign(row.id)) row.id = `${row.id}-${crypto.randomBytes(3).toString("hex")}`;
  const { error } = await db().from("designs").insert(row);
  if (error) {
    await removeImage(image.storagePath);
    throw new Error(`Supabase create design failed: ${error.message}`);
  }
  return row;
}

/** Edits name, collection, order, "boja po izboru" and "istaknuto". */
export async function updateDesign({ id, name, collection, sort, recolorable, featured }) {
  const current = getDesign(id);
  if (!current) throw new AdminInputError("Dizajn nije pronađen.");
  const patch = {};

  if (name !== undefined) {
    patch.name = cleanText(name, 120);
    if (!patch.name) throw new AdminInputError("Unesite naziv dizajna.");
  }
  const targetCollection = collection !== undefined && collection !== current.collection ? collection : current.collection;
  if (targetCollection !== current.collection) {
    requireCollection(current.category, targetCollection);
    patch.collection = targetCollection;
    patch.sort = nextSort(current.category, targetCollection);
  }
  // The URL follows the name and collection; the id stays, so orders and carts keep working.
  if (patch.name || patch.collection) {
    patch.slug = freeSlug(current.category, targetCollection, slugify(patch.name || current.name), id);
  }
  if (sort !== undefined && Number.isInteger(sort) && !patch.collection) patch.sort = sort;
  if (recolorable !== undefined && current.category === "zidni-stikeri") patch.recolorable = Boolean(recolorable);
  if (featured !== undefined) patch.featured = Boolean(featured);

  unwrap(await db().from("designs").update(patch).eq("id", id), "update design");
  return { ...current, ...patch };
}

export async function deleteDesign({ id }) {
  const current = getDesign(id);
  if (!current) throw new AdminInputError("Dizajn nije pronađen.");
  unwrap(await db().from("designs").delete().eq("id", id), "delete design");
  await removeImage(current.storagePath);
}

/** Saves a new order for the designs of one collection (ids in display order). */
export async function reorderDesigns({ category, collection, ids }) {
  requireCollection(category, collection);
  const inCollection = new Set(getDesigns(category, collection).map((d) => d.id));
  if (!Array.isArray(ids) || ids.length !== inCollection.size || !ids.every((id) => inCollection.has(id))) {
    throw new AdminInputError("Redosled nije ispravan. Osvežite stranicu i pokušajte ponovo.");
  }
  await Promise.all(ids.map((id, i) => db().from("designs").update({ sort: i + 1 }).eq("id", id).then((r) => unwrap(r, "reorder designs"))));
}
