import { test } from "node:test";
import assert from "node:assert/strict";
import { JSON_DESIGNS, collectionWithTheme, getCollection, getCollections, getThemes, legacyProduct, searchJsonDesigns, setCatalog } from "../lib/catalog.js";
import { readAdminFilter } from "../lib/designs-admin.js";
import { listMetadata, readListQuery } from "../lib/design-list.js";
import { orderableDesigns } from "../lib/designs.js";
import { buildOrder } from "../lib/orders.js";
import { cleanQuery, fold, isSlug, pickTheme, searchWords } from "../lib/search.js";

const line = (designId) => ({ category: "zidni-stikeri", designId, options: { size: "srednja", color: "crna" }, quantity: 1 });

test("search ignores case and diacritics, and limits the query", () => {
  assert.equal(fold("Đak ČĆŽŠ"), "djak cczs");
  assert.deepEqual(searchWords("  Žuta, ŽUTA  košarka "), ["zuta", "kosarka"]);
  assert.equal(cleanQuery("a".repeat(500)).length, 80);
  assert.equal(searchWords("a b c d e f g h i j k").length, 8);
  assert.deepEqual(searchWords("%_'"), []);
  assert.equal(isSlug("../x"), false);
});

test("lists come in groups of 24 without repeats, in a stable order", () => {
  const seen = [];
  for (let offset = 0; ; offset += 24) {
    const { items, total } = searchJsonDesigns({ category: "tapete", offset });
    seen.push(...items.map((d) => d.id));
    if (offset + items.length >= total) break;
    assert.equal(items.length, 24);
  }
  assert.equal(new Set(seen).size, JSON_DESIGNS.filter((d) => d.category === "tapete").length);
  assert.equal(seen.length, new Set(seen).size);
});

test("a design that is not among the active ones cannot be ordered, and the others are still checked", () => {
  const [a, b] = JSON_DESIGNS.filter((d) => d.category === "zidni-stikeri");
  const cart = buildOrder({ items: [line(a.id), line(b.id)] }, undefined, new Map([[a.id, a]]));
  assert.equal(cart.ok, false);
  assert.deepEqual(cart.errors.map((e) => [e.index, e.code]), [[1, "unavailable"]]);
  assert.equal(cart.items.length, 1);
});

test("ordering reads only the requested designs and survives odd ids", async () => {
  const found = await orderableDesigns([JSON_DESIGNS[0].id, "nema", null, {}, "x".repeat(5000)]);
  assert.deepEqual([...found.keys()], [JSON_DESIGNS[0].id]);
});

test("searches and subcategories are not indexed; pages of the list have their own canonical", () => {
  const meta = (params) => listMetadata({ title: "T", href: "/tapete", query: readListQuery(params) });
  assert.equal(meta({}).alternates.canonical, "/tapete");
  assert.equal(meta({ strana: "2" }).alternates.canonical, "/tapete?strana=2");
  assert.equal(meta({ strana: "-1" }).alternates.canonical, "/tapete");
  assert.equal(meta({ q: "cvet" }).robots.index, false);
  assert.equal(meta({ q: "cvet" }).alternates, undefined);
  assert.equal(meta({ pod: "fudbal" }).robots.index, false);
  assert.equal(meta({ tema: "sport" }).robots.index, false);
});

test("admin filters accept only known values", () => {
  const f = readAdminFilter({ vrsta: "nema", kategorija: "sport", status: "x", upozorenja: "rights", strana: "0" });
  assert.deepEqual([f.category, f.collection, f.status, f.warnings, f.page], ["", "", "all", "rights", 1]);
});

test("a collection without active designs is hidden from the shop and visible in the admin", () => {
  setCatalog({ collections: [{ category: "tapete", slug: "a", label: "A" }, { category: "tapete", slug: "b", label: "B" }], counts: [{ category: "tapete", collection: "a", subcollection: null, count: 2 }] });
  assert.deepEqual(getCollections("tapete").map((c) => c.slug), ["a"]);
  assert.equal(getCollections("tapete", { withEmpty: true }).length, 2);
});

test("themes count their subcategories, hide without active designs, and lead old addresses to the collection", () => {
  const sub = (slug, parent) => ({ category: "zidni-stikeri", collection: "u-boji", slug, label: slug, parent });
  const count = (subcollection, n) => ({ category: "zidni-stikeri", collection: "u-boji", subcollection, count: n });
  setCatalog({
    collections: [{ category: "zidni-stikeri", slug: "u-boji", label: "Boja" }, { category: "zidni-stikeri", slug: "sport", label: "Sport" }],
    subcollections: [sub("sport", null), sub("fudbal", "sport"), sub("tenis", "sport"), sub("kuhinja", null), sub("hrana", "kuhinja")],
    counts: [count("fudbal", 3), count("sport", 1), count(null, 2)],
  });
  const collection = getCollection("zidni-stikeri", "u-boji");
  assert.equal(collection.count, 6);
  assert.equal(collection.subcollections.find((s) => s.slug === "sport").count, 4);
  const themes = getThemes(collection);
  assert.deepEqual(themes, [{ slug: "sport", label: "sport", subs: [{ slug: "fudbal", label: "fudbal" }] }]);
  assert.deepEqual(pickTheme(themes, { tema: "sport", pod: "tenis" }), { tema: "sport", pod: "" });
  assert.deepEqual(pickTheme(themes, { tema: "", pod: "fudbal" }), { tema: "sport", pod: "fudbal" });
  assert.deepEqual(pickTheme(themes, { tema: "kuhinja" }), { tema: "", pod: "" });
  assert.equal(getCollection("zidni-stikeri", "sport"), null);
  assert.equal(collectionWithTheme("zidni-stikeri", "sport").slug, "u-boji");
  assert.equal(collectionWithTheme("zidni-stikeri", "fudbal"), null);
});

test("old product addresses lead to a page or a picture", () => {
  assert.equal(legacyProduct("nema"), null);
  assert.equal(legacyProduct("__proto__"), null);
});
