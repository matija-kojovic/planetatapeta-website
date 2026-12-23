// Site data: texts, price overrides, fixed-price products and orders.
//
// Reads of texts and products are synchronous: lib/store.js loads them (from
// Supabase or the JSON files) with setSiteData() before a page renders.
// Writes and orders go to Supabase when SUPABASE_SECRET_KEY is set; otherwise
// to data/database/*.json, which works on a server with a writable disk (local
// development, a VPS). On a read-only deployment without Supabase, writes fail
// with StorageUnavailableError and callers handle that explicitly.
import "server-only";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { canWriteSupabase, isSupabaseConfigured, supabaseAdmin, unwrap } from "./supabase.js";

const DB_DIR = path.join(process.cwd(), "data", "database");
const FILES = {
  orders: path.join(DB_DIR, "orders.json"),
  products: path.join(DB_DIR, "products.json"),
  content: path.join(DB_DIR, "content.json"),
  prices: path.join(DB_DIR, "prices.json"),
};

/** False where admin edits and orders cannot be saved (read-only disk and no Supabase secret key). */
export function isStorageWritable() {
  if (canWriteSupabase()) return true;
  if (isSupabaseConfigured()) return false;
  try {
    fs.accessSync(DB_DIR, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export class StorageUnavailableError extends Error {
  constructor(cause) {
    super("Storage is not writable on this server");
    this.name = "StorageUnavailableError";
    this.cause = cause;
  }
}

/** With Supabase configured but no secret key, writes cannot happen. */
function requireWritableSupabase() {
  if (!canWriteSupabase()) throw new StorageUnavailableError(new Error("SUPABASE_SECRET_KEY is not set"));
  return supabaseAdmin();
}

export const DEFAULT_CONTENT = {
  hero: {
    title: "Tapete po meri vašeg zida i zidni stikeri u tri veličine",
    subtitle:
      "Izaberite dizajn, unesite dimenzije i odmah vidite cenu. Štampamo foto tapete, zidne stikere i nalepnice.",
    buttonText: "Pogledajte tapete",
  },
  header: { announcement: "" },
  contact: {
    city: "Beograd",
    email: "planetatapeta20@gmail.com",
    phone: "+381 62 814 8444",
    instagram: "https://www.instagram.com/planetatapeta/",
  },
  seo: {
    title: "PLANETATAPETA — foto tapete, zidni stikeri i nalepnice po meri",
    description:
      "Foto tapete po meri zida, zidni stikeri i izrada nalepnica. Izaberite dizajn, unesite dimenzije i poručite online.",
  },
};

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf-8"));
  } catch (error) {
    if (error.code !== "ENOENT") console.error(`Could not read ${path.basename(file)}:`, error.message);
    return fallback;
  }
}

/** Writes atomically (temp file + rename) so a crash never leaves half-written JSON. */
function writeJson(file, data) {
  try {
    fs.mkdirSync(DB_DIR, { recursive: true });
    const tmp = `${file}.${crypto.randomBytes(4).toString("hex")}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
  } catch (error) {
    if (["EROFS", "EACCES", "EPERM", "ENOENT"].includes(error.code)) throw new StorageUnavailableError(error);
    throw error;
  }
}

// ── Content ──────────────────────────────────────────────────────────────────

// ── Data loaded by lib/store.js ──────────────────────────────────────────────

let site = { content: {}, products: [] };

/** Sets the stored texts and products for this bundle (called by lib/store.js). */
export function setSiteData({ content, products }) {
  site = { content: content || {}, products: Array.isArray(products) ? products : [] };
}

/** Site content merged over defaults, so missing or legacy fields never break rendering. */
export function getContent() {
  const stored = site.content;
  // Older content files stored the headline in two parts.
  const legacyTitle = [stored.hero?.titleLine1, stored.hero?.titleLine2].filter(Boolean).join(" ");
  return {
    hero: { ...DEFAULT_CONTENT.hero, ...(legacyTitle ? { title: legacyTitle } : {}), ...pick(stored.hero, ["title", "subtitle", "buttonText"]) },
    header: { ...DEFAULT_CONTENT.header, ...pick(stored.header, ["announcement"], ["announcement"]) },
    contact: { ...DEFAULT_CONTENT.contact, ...pick(stored.contact, Object.keys(DEFAULT_CONTENT.contact), OPTIONAL_CONTACT) },
    seo: { ...DEFAULT_CONTENT.seo, ...pick(stored.seo, ["title", "description"]) },
  };
}

async function saveSetting(key, value, file) {
  if (isSupabaseConfigured()) {
    const db = requireWritableSupabase();
    unwrap(await db.from("settings").upsert({ key, value, updated_at: new Date().toISOString() }), `save ${key}`);
  } else {
    writeJson(file, value);
  }
}

export async function saveContent(content) {
  await saveSetting("content", content, FILES.content);
  return content;
}

// Optional fields the admin may clear; an empty saved value must not fall back to the default.
const OPTIONAL_CONTACT = ["instagram"];

function pick(source, keys, optional = []) {
  const out = {};
  if (!source || typeof source !== "object") return out;
  for (const key of keys) {
    if (typeof source[key] !== "string") continue;
    if (source[key].trim() !== "" || optional.includes(key)) out[key] = source[key];
  }
  return out;
}

// ── Price overrides (managed in the admin; defaults live in lib/pricing.js) ──

export async function savePriceOverrides(overrides) {
  await saveSetting("prices", overrides, FILES.prices);
}

// ── Fixed-price products (managed in the admin) ──────────────────────────────

export const getProducts = () => site.products;

export const getProduct = (id) => getProducts().find((p) => p.id === id) || null;

/** Replaces the product list (order included). */
export async function saveProducts(products) {
  if (!isSupabaseConfigured()) return writeJson(FILES.products, products);
  const db = requireWritableSupabase();
  const rows = products.map(({ id, ...data }, sort) => ({ id, data, sort }));
  if (rows.length) unwrap(await db.from("products").upsert(rows), "save products");
  const keep = rows.map((r) => r.id);
  const remove = db.from("products").delete();
  unwrap(await (keep.length ? remove.not("id", "in", `(${keep.map((id) => `"${id}"`).join(",")})`) : remove.neq("id", "")), "delete products");
}

// ── Orders ───────────────────────────────────────────────────────────────────

const orderFromRow = (row) => ({ ...row.data, id: row.id, createdAt: row.created_at, status: row.status });

/** All orders, newest first. */
export async function getOrders() {
  if (!isSupabaseConfigured()) {
    const orders = readJson(FILES.orders, []);
    return Array.isArray(orders) ? orders : [];
  }
  const db = requireWritableSupabase();
  const rows = unwrap(await db.from("orders").select("*").order("created_at", { ascending: false }).limit(1000), "read orders");
  return rows.map(orderFromRow);
}

const newOrderId = () => `PS-${crypto.randomInt(100000, 1000000)}`;

/** Creates the order record. Persisting may fail; the record is still returned, with persisted: false. */
export async function createOrder(order) {
  const record = { id: newOrderId(), createdAt: new Date().toISOString(), status: "U obradi", ...order };

  if (!isSupabaseConfigured()) {
    const orders = await getOrders();
    while (orders.some((o) => o.id === record.id)) record.id = newOrderId();
    try {
      writeJson(FILES.orders, [record, ...orders]);
      return { order: record, persisted: true };
    } catch (error) {
      if (!(error instanceof StorageUnavailableError)) throw error;
      return { order: record, persisted: false };
    }
  }

  try {
    const db = requireWritableSupabase();
    const { id, createdAt, status, ...data } = record;
    for (let attempt = 0; attempt < 5; attempt++) {
      const { error } = await db.from("orders").insert({ id: record.id, created_at: createdAt, status, data });
      if (!error) return { order: record, persisted: true };
      if (error.code !== "23505") throw new Error(error.message); // 23505: the id is taken, try another
      record.id = newOrderId();
    }
    throw new Error("no free order id");
  } catch (error) {
    // The order is still e-mailed; the caller decides what to tell the customer.
    console.error("Order could not be stored:", error.message);
    return { order: record, persisted: false };
  }
}

export const ORDER_STATUSES = ["U obradi", "U štampi", "Poslato", "Isporučeno"];

export async function updateOrderStatus(id, status) {
  if (!isSupabaseConfigured()) {
    const orders = await getOrders();
    const order = orders.find((o) => o.id === id);
    if (!order) return null;
    order.status = status;
    writeJson(FILES.orders, orders);
    return order;
  }
  const db = requireWritableSupabase();
  const rows = unwrap(await db.from("orders").update({ status }).eq("id", id).select("*"), "update order");
  return rows[0] ? orderFromRow(rows[0]) : null;
}
