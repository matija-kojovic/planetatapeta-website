// Admin reads and writes for designs, collections and subcategories. Supabase only,
// with the secret key: every caller checks the admin session first (requireAdmin or
// the admin layout). The rules that must hold together (activation, deletion, free
// addresses) are database functions, so they run in one transaction.
import "server-only";
import crypto from "node:crypto";
import { DESIGN_CATEGORIES, getCollection, getCollections } from "./catalog.js";
import { StorageUnavailableError } from "./db.js";
import { designFromRow } from "./designs.js";
import { prepareFoil, prepareImage } from "./images.js";
import { PAGE_SIZE, cleanQuery, isSlug, searchWords } from "./search.js";
import { slugify } from "./slug.js";
import { STORAGE_BUCKET, canWriteSupabase, supabaseAdmin, unwrap } from "./supabase.js";

export class AdminInputError extends Error {}

function db() {
  if (!canWriteSupabase()) throw new StorageUnavailableError(new Error("Supabase is not configured"));
  return supabaseAdmin();
}

const cleanText = (value, max) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "");

/** Tags from a list or a comma separated text: trimmed, without repeats. */
function cleanTags(value) {
  const list = Array.isArray(value) ? value : String(value ?? "").split(",");
  const seen = new Map();
  for (const item of list) {
    const tag = cleanText(item, 40);
    if (tag) seen.set(tag.toLocaleLowerCase("sr"), tag);
  }
  return [...seen.values()].slice(0, 30);
}

function requireCategory(category) {
  if (!DESIGN_CATEGORIES.includes(category)) throw new AdminInputError("Nepoznata vrsta proizvoda.");
}

function requireCollection(category, slug) {
  requireCategory(category);
  const collection = getCollection(category, slug, { withEmpty: true });
  if (!collection) throw new AdminInputError("Kolekcija ne postoji.");
  return collection;
}

/** A theme or a subcategory; empty means neither. */
function requireSubcollection(collection, slug) {
  if (!slug) return null;
  if (!collection.subcollections.some((s) => s.slug === slug)) throw new AdminInputError("Tema ili potkategorija ne postoji u izabranoj kolekciji.");
  return slug;
}

// ── Reading ──────────────────────────────────────────────────────────────────

export const STATUS_FILTERS = ["all", "active", "inactive", "archived"];
export const WARNING_FILTERS = ["all", "none", "any", "rights", "quality", "duplicate", "content", "description", "image"];

/** Filter from the address of the admin page; invalid values count as absent. */
export function readAdminFilter(params = {}) {
  const category = DESIGN_CATEGORIES.includes(params.vrsta) ? params.vrsta : "";
  const collection = category && isSlug(params.kategorija) ? params.kategorija : "";
  return {
    q: cleanQuery(params.q),
    category,
    collection,
    subcollection: collection && isSlug(params.potkategorija) ? params.potkategorija : "",
    status: STATUS_FILTERS.includes(params.status) ? params.status : "all",
    warnings: WARNING_FILTERS.includes(params.upozorenja) ? params.upozorenja : "all",
    page: /^[1-9]\d{0,3}$/.test(params.strana) ? Number(params.strana) : 1,
  };
}

const toQuery = ({ q, category, collection, subcollection, status, warnings }) => ({
  category: category || null,
  collection: collection || null,
  subcollection: subcollection || null,
  status,
  warnings,
  words: searchWords(q),
});

const adminDesign = (row) => ({ ...designFromRow(row), version: row.updated_at });

/** One page of designs with the counts: { items, filtered, total, active, inactive, archived }. */
export async function listAdminDesigns(filter) {
  const result = unwrap(await db().rpc("admin_list_designs", { f: toQuery(filter), p_limit: PAGE_SIZE, p_offset: (filter.page - 1) * PAGE_SIZE }), "list designs for admin");
  return { ...result, items: result.items.map(adminDesign) };
}

/** Every design matching the filter: [{ id, v, warned }]. */
export const adminDesignIds = async (filter) => unwrap(await db().rpc("admin_design_ids", { f: toQuery(filter) }), "read design ids");

/** Any design, also an inactive one, or null. Admin only. */
export async function getAdminDesign(id) {
  if (typeof id !== "string" || !id) return null;
  const rows = unwrap(await db().from("designs").select("*").eq("id", id).limit(1), "read design");
  return rows[0] ? adminDesign(rows[0]) : null;
}

async function requireDesign(id) {
  const design = await getAdminDesign(id);
  if (!design) throw new AdminInputError("Dizajn nije pronađen. Osvežite stranicu.");
  return design;
}

// ── Collections, themes and subcategories ────────────────────────────────────────────

export async function createCollection({ category, label, singular, description }) {
  requireCategory(category);
  label = cleanText(label, 80);
  singular = cleanText(singular, 80) || label;
  description = cleanText(description, 500);
  if (!label) throw new AdminInputError("Unesite naziv kolekcije.");
  const slug = slugify(label);
  if (!slug) throw new AdminInputError("Naziv mora sadržati bar jedno slovo ili broj.");
  const all = getCollections(category, { withEmpty: true });
  const sameName = (c) => c.slug === slug || c.label.toLocaleLowerCase("sr") === label.toLocaleLowerCase("sr");
  if (all.some(sameName)) throw new AdminInputError("Kolekcija sa tim nazivom već postoji.");
  const sort = Math.max(0, ...all.map((c) => c.sort ?? 0)) + 1;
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
  if (Object.keys(patch).length) unwrap(await db().from("collections").update(patch).eq("category", category).eq("slug", slug), "update collection");
  return { category, slug, ...patch };
}

const countIn = async (category, collection, subcollection) => {
  let query = db().from("designs").select("id", { count: "exact", head: true }).eq("category", category).eq("collection", collection);
  if (subcollection) query = query.eq("subcollection", subcollection);
  const { count, error } = await query;
  if (error) throw new Error(`Supabase count designs failed: ${error.message}`);
  return count;
};

export async function deleteCollection({ category, slug }) {
  requireCollection(category, slug);
  const count = await countIn(category, slug);
  if (count) throw new AdminInputError(`Kolekcija nije prazna: prvo premestite ili obrišite njene dizajne (${count}, uključujući neaktivne i arhivirane).`);
  unwrap(await db().from("collections").delete().eq("category", category).eq("slug", slug), "delete collection");
}

/** A subcategory belongs to a theme; a theme belongs to nothing but its collection. */
function requireTheme(collection, slug) {
  const theme = collection.subcollections.find((s) => s.slug === slug);
  if (!theme || theme.parent) throw new AdminInputError("Izaberite postojeću temu.");
  return slug;
}

/** With parent: a subcategory of that theme. Without: a new theme. */
export async function createSubcollection({ category, collection, parent, label }) {
  const target = requireCollection(category, collection);
  const theme = parent ? requireTheme(target, parent) : null;
  label = cleanText(label, 80);
  const slug = slugify(label);
  if (!slug) throw new AdminInputError("Unesite naziv.");
  if (target.subcollections.some((s) => s.slug === slug)) throw new AdminInputError("Tema ili potkategorija sa tim nazivom već postoji u kolekciji.");
  const beside = target.subcollections.filter((s) => s.parent === theme);
  const row = { category, collection, slug, label, parent: theme, sort: Math.max(0, ...beside.map((s) => s.sort ?? 0)) + 1 };
  unwrap(await db().from("subcollections").insert(row), "create subcategory");
  return row;
}

/** New name, and for a subcategory another theme. A theme stays a theme. */
export async function updateSubcollection({ category, collection, slug, label, parent }) {
  const target = requireCollection(category, collection);
  requireSubcollection(target, slug || "-");
  const patch = { label: cleanText(label, 80) };
  if (!patch.label) throw new AdminInputError("Unesite naziv.");
  if (parent !== undefined) {
    if (!target.subcollections.find((s) => s.slug === slug).parent) throw new AdminInputError("Tema ne može da se premesti u drugu temu.");
    patch.parent = requireTheme(target, parent);
  }
  unwrap(await db().from("subcollections").update(patch).eq("category", category).eq("collection", collection).eq("slug", slug), "update subcategory");
  return { category, collection, slug, ...patch };
}

export async function deleteSubcollection({ category, collection, slug }) {
  const target = requireCollection(category, collection);
  requireSubcollection(target, slug || "-");
  if (target.subcollections.some((s) => s.parent === slug)) throw new AdminInputError("Tema ima potkategorije. Prvo ih premestite ili obrišite.");
  const count = await countIn(category, collection, slug);
  if (count) throw new AdminInputError(`Nije prazna (${count}). Prvo premestite njene dizajne.`);
  unwrap(await db().from("subcollections").delete().eq("category", category).eq("collection", collection).eq("slug", slug), "delete subcategory");
}

// ── Images ───────────────────────────────────────────────────────────────────

const publicUrl = (storagePath) => `${process.env.SUPABASE_URL}/storage/v1/object/public/${STORAGE_BUCKET}/${storagePath}`;

const unreadable = () => new AdminInputError("Slika ne može da se pročita. Pokušajte sa JPG, PNG ili WebP fajlom.");

/** Uploads one prepared file under a new random name; its address is never reused, so it can be cached for good. */
async function upload(buffer, name) {
  unwrap(await db().storage.from(STORAGE_BUCKET).upload(name, buffer, { contentType: "image/webp", cacheControl: "31536000", upsert: false }), "upload image");
}

/** Stores a prepared image and its thumbnail: both, or neither. */
async function storePrepared(image, folder) {
  const name = `${folder}/${crypto.randomBytes(12).toString("hex")}`;
  const files = { storage_path: `${name}.webp`, thumb_path: `${name}-mala.webp` };
  try {
    await upload(image.buffer, files.storage_path);
    await upload(image.thumb, files.thumb_path);
  } catch (error) {
    await removeFiles(Object.values(files));
    throw error;
  }
  return { ...files, src: publicUrl(files.storage_path), thumb_src: publicUrl(files.thumb_path), width: image.width, height: image.height, color: image.color };
}

/** Uploads an image for a fixed-price product; returns its address. */
export async function storeImage(bytes, folder) {
  const image = await prepareImage(bytes, { opaque: true }).catch(() => {
    throw unreadable();
  });
  const name = `${folder}/${crypto.randomBytes(12).toString("hex")}.webp`;
  await upload(image.buffer, name);
  return { src: publicUrl(name), storagePath: name };
}

/** Removes files from Storage. A failure leaves an unused file behind, which is logged but does not undo the edit. */
async function removeFiles(paths) {
  const files = paths.filter(Boolean);
  if (!files.length) return;
  const { error } = await db().storage.from(STORAGE_BUCKET).remove(files);
  if (error) console.error("Images could not be removed from Storage:", files.join(", "), error.message);
}

/** Removes the files that no design, product or order uses. */
async function removeUnused(paths) {
  const files = paths.filter(Boolean);
  if (files.length) await removeFiles(unwrap(await db().rpc("admin_unused_files", { p_paths: files }), "check unused files"));
}

/** Prepares an uploaded picture; for "boja po izboru" it must really be a drawing in one colour. */
async function prepare(bytes, { category, recolorable }) {
  try {
    if (!recolorable) return await prepareImage(bytes, { opaque: category !== "zidni-stikeri" });
    const foil = await prepareFoil(bytes);
    if (foil.problem) throw new AdminInputError(`${foil.problem} Isključite „Boja po izboru” ili izaberite drugu sliku.`);
    return foil;
  } catch (error) {
    if (error instanceof AdminInputError) throw error;
    throw unreadable();
  }
}

// ── Designs ──────────────────────────────────────────────────────────────────

/** Adds a design from an uploaded image, inactive. Without a name: "Cvetna tapeta 24". */
export async function createDesign({ category, collection, subcollection, name, alt, tags, recolorable, bytes }) {
  const target = requireCollection(category, collection);
  const sub = requireSubcollection(target, subcollection);
  const canRecolor = category === "zidni-stikeri" && Boolean(recolorable);
  name = cleanText(name, 120);
  if (!name) {
    const last = unwrap(await db().from("designs").select("sort").eq("category", category).eq("collection", collection).order("sort", { ascending: false }).limit(1), "read last design");
    name = `${target.singular} ${String((last[0]?.sort ?? 0) + 1).padStart(2, "0")}`;
  }
  const image = await storePrepared(await prepare(bytes, { category, recolorable: canRecolor }), `designs/${category}`);
  try {
    const row = { ...image, category, collection, subcollection: sub, name, slug: slugify(name), alt: cleanText(alt, 300), tags: cleanTags(tags), recolorable: canRecolor };
    return adminDesign(unwrap(await db().rpc("admin_insert_design", { p: row }), "create design"));
  } catch (error) {
    await removeFiles([image.storage_path, image.thumb_path]);
    throw error;
  }
}

const CHANGED = "Dizajn je u međuvremenu izmenjen. Osvežite stranicu i pokušajte ponovo.";

/** Writes only if the design is still the version the admin was looking at. */
async function patchDesign(current, version, patch) {
  if (typeof version !== "string" || !version) throw new AdminInputError(CHANGED);
  const rows = unwrap(await db().from("designs").update(patch).eq("id", current.id).eq("updated_at", version).select("*"), "update design");
  if (!rows.length) throw new AdminInputError(CHANGED);
  return adminDesign(rows[0]);
}

/** Edits the data of a design. Its address (path) and id never change. */
export async function updateDesign({ id, version, name, alt, tags, synonyms, collection, subcollection, recolorable, featured }) {
  const current = await requireDesign(id);
  const patch = {};
  if (name !== undefined) {
    patch.name = cleanText(name, 120);
    if (!patch.name) throw new AdminInputError("Unesite naziv dizajna.");
  }
  if (alt !== undefined) {
    patch.alt = cleanText(alt, 300);
    if (!patch.alt && current.active) throw new AdminInputError("Aktivan dizajn mora imati alt tekst.");
  }
  if (tags !== undefined) patch.tags = cleanTags(tags);
  if (synonyms !== undefined) patch.synonyms = cleanTags(synonyms);
  if (featured !== undefined) patch.featured = Boolean(featured);

  const target = requireCollection(current.category, collection ?? current.collection);
  if (target.slug !== current.collection) {
    const others = unwrap(await db().from("designs").select("slug, sort").eq("category", current.category).eq("collection", target.slug).order("sort", { ascending: false }).limit(1), "read last design");
    patch.collection = target.slug;
    patch.sort = (others[0]?.sort ?? 0) + 1;
    patch.slug = await freeSlug(current.category, target.slug, current.slug);
    patch.subcollection = null;
  }
  if (subcollection !== undefined) patch.subcollection = requireSubcollection(target, subcollection);

  let image = null;
  if (recolorable !== undefined && current.category === "zidni-stikeri" && Boolean(recolorable) !== current.recolorable) {
    patch.recolorable = Boolean(recolorable);
    if (patch.recolorable && current.image_status === "problem") throw new AdminInputError(`Izbor boje nije moguć: ${current.image_note || "slika nije spremna."} Zamenite sliku.`);
    // An uploaded picture is prepared for recolouring now; the ones from the repository work as they are.
    if (patch.recolorable && current.storage_path) {
      const file = unwrap(await db().storage.from(STORAGE_BUCKET).download(current.storage_path), "download image");
      image = await storePrepared(await prepare(Buffer.from(await file.arrayBuffer()), { category: current.category, recolorable: true }), `designs/${current.category}`);
      Object.assign(patch, image);
    }
  }
  if (!Object.keys(patch).length) return current;
  try {
    const updated = await patchDesign(current, version, patch);
    if (image) await removeUnused([current.storage_path, current.thumb_path]);
    return updated;
  } catch (error) {
    if (image) await removeFiles([image.storage_path, image.thumb_path]);
    throw error;
  }
}

/** The slug column stays unique within a collection; the public address does not depend on it. */
async function freeSlug(category, collection, base) {
  for (let n = 1; n < 1000; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    const taken = unwrap(await db().from("designs").select("id").eq("category", category).eq("collection", collection).eq("slug", slug).limit(1), "check slug");
    if (!taken.length) return slug;
  }
  throw new Error("no free slug");
}

/** New picture for the same design: the id, address and data stay. The old files go once nothing uses them. */
export async function replaceDesignImage({ id, version, recolorable, bytes }) {
  const current = await requireDesign(id);
  const canRecolor = current.category === "zidni-stikeri" && Boolean(recolorable);
  const image = await storePrepared(await prepare(bytes, { category: current.category, recolorable: canRecolor }), `designs/${current.category}`);
  let updated;
  try {
    updated = await patchDesign(current, version, { ...image, recolorable: canRecolor, image_status: "ready", image_note: "" });
  } catch (error) {
    await removeFiles([image.storage_path, image.thumb_path]);
    throw error;
  }
  const { error } = await db().from("design_sources").update({ image_replaced_at: new Date().toISOString() }).eq("design_id", id);
  if (error) console.error("Image replacement was not noted at the source:", error.message);
  await removeUnused([current.storage_path, current.thumb_path]);
  return updated;
}

const MAX_BULK = 5000;

/** items: [{ id, v }], exactly the designs the admin confirmed. Returns { done: [{ id, v }], failed: [{ id, name, reason }] }. */
export async function setDesignsActive({ items, active }) {
  if (typeof active !== "boolean" || !Array.isArray(items) || !items.length || items.length > MAX_BULK) throw new AdminInputError("Izaberite dizajne.");
  if (!items.every((i) => i && typeof i.id === "string" && typeof i.v === "string" && !Number.isNaN(Date.parse(i.v)))) throw new AdminInputError("Izbor nije ispravan. Osvežite stranicu.");
  const unique = [...new Map(items.map(({ id, v }) => [id, { id, v }])).values()];
  return unwrap(await db().rpc("admin_set_active", { p_items: unique, p_active: active }), "change visibility");
}

/** Archiving takes a design off the site and out of the usual admin list; orders and files are kept. */
export async function archiveDesign({ id, version, archived }) {
  const current = await requireDesign(id);
  return patchDesign(current, version, archived ? { active: false, featured: false, archived_at: new Date().toISOString() } : { archived_at: null });
}

export async function moveDesign({ id, delta }) {
  if (delta !== 1 && delta !== -1) throw new AdminInputError("Neispravan pomeraj.");
  await requireDesign(id);
  unwrap(await db().rpc("admin_move_design", { p_id: id, p_delta: delta }), "move design");
}

export async function deleteDesign({ id }) {
  const result = unwrap(await db().rpc("admin_delete_design", { p_id: id }), "delete design");
  if (result.reason === "ordered") throw new AdminInputError("Dizajn postoji u porudžbini, pa ne može da se obriše. Arhivirajte ga: nestaje sa sajta, a porudžbina ostaje potpuna.");
  if (!result.deleted) throw new AdminInputError("Dizajn nije pronađen. Osvežite stranicu.");
  await removeFiles(result.files);
}
