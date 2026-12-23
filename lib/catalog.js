// Product catalog: categories, design collections and designs.
//
// Categories are fixed in code. Collections come from the store (Supabase or
// data/designs.json): lib/store.js puts them here with setCatalog() before a page
// renders, so the getters below stay synchronous. Designs are read a group at a
// time in lib/designs.js, never all at once.
// Server-side module; client components receive the data they need as props.
import designsJson from "../data/designs.json" with { type: "json" };
import { PAGE_SIZE, fold } from "./search.js";

export const CATEGORIES = [
  {
    slug: "tapete",
    label: "Tapete",
    navLabel: "Tapete",
    hasDesigns: true,
    metaTitle: "Tapete po meri",
    metaDescription:
      "Foto tapete štampane po meri vašeg zida, u tri vrste materijala. Izaberite dizajn, unesite širinu i visinu i odmah vidite cenu.",
    summary: "Foto tapete štampane po meri vašeg zida, u tri vrste materijala.",
    intro:
      "Izaberite dizajn, unesite širinu i visinu zida i odmah vidite cenu. Tapetu štampamo tačno po vašim merama, a ugradnju možete dodati uz porudžbinu.",
    collections: {
      decije: "Veseli motivi za dečije sobe: životinje, oblaci i crtani likovi.",
      cvetne: "Cvetni motivi koji unose toplinu u prostor.",
      "3d": "Dizajni koji daju iluziju dubine i prostora.",
      grad: "Gradski pejzaži i urbani motivi.",
      mermer: "Motivi mermera za miran, elegantan zid.",
    },
  },
  {
    slug: "zidni-stikeri",
    label: "Zidni stikeri",
    navLabel: "Zidni stikeri",
    hasDesigns: true,
    metaTitle: "Zidni stikeri u tri veličine",
    metaDescription: "Dekorativni zidni stikeri u tri veličine. Jednobojne dizajne štampamo u boji po vašem izboru. Izaberite veličinu i odmah vidite cenu.",
    summary: "Dekorativni stikeri za zidove i staklo, u tri veličine.",
    intro:
      "Izaberite jednu od tri veličine i pogledajte kako stiker izgleda na zidu vaše boje. Jednobojne stikere štampamo u boji po vašem izboru, na standardnoj foliji.",
    collections: {
      "u-boji": "Jednobojni zidni stikeri za koje sami birate boju folije.",
      decije: "Veseli motivi za dečije sobe.",
      soba: "Stikeri za dnevnu sobu, spavaću sobu i druge prostore.",
    },
  },
  {
    slug: "izrada-nalepnica",
    label: "Izrada nalepnica",
    navLabel: "Nalepnice",
    hasDesigns: false,
    metaTitle: "Izrada nalepnica po meri",
    metaDescription: "Nalepnice sa vašim logom ili dizajnom. Unesite dimenzije i količinu, izaberite materijal i sečenje i odmah vidite cenu.",
    summary: "Nalepnice sa vašim logom ili dizajnom, za sve vrste podloga.",
    intro:
      "Unesite dimenzije i količinu, izaberite materijal i način sečenja. Cena se računa po kvadratnom centimetru i odmah je vidite.",
  },
];

export const getCategory = (slug) => CATEGORIES.find((c) => c.slug === slug) || null;

/** Categories whose designs are managed in the admin. */
export const DESIGN_CATEGORIES = CATEGORIES.filter((c) => c.hasDesigns).map((c) => c.slug);

const CATEGORY_ORDER = Object.fromEntries(CATEGORIES.map((c, i) => [c.slug, i]));

// Hand-picked for the homepage in the JSON catalogue; in Supabase this is the designs.featured flag.
// Designs showing trademarks or real people are deliberately not featured (see README, "Remaining issues").
const FEATURED_IDS = [
  "tapete/cvetne/cvetna-tapeta-09",
  "tapete/grad/gradska-tapeta-04",
  "tapete/decije/decija-tapeta-03",
  "tapete/3d/3d-tapeta-05",
  "zidni-stikeri/soba/stiker-za-sobu-01",
  "tapete/cvetne/cvetna-tapeta-06",
  "tapete/mermer/mermerna-tapeta-03",
  "tapete/cvetne/cvetna-tapeta-14",
];

/** Collections and designs from data/designs.json, in the same shape as the Supabase tables. */
export function jsonCatalog() {
  return {
    collections: designsJson.collections.map((c, i) => ({
      category: c.category,
      slug: c.slug,
      label: c.label,
      singular: c.singular,
      description: getCategory(c.category)?.collections?.[c.slug] || "",
      sort: i,
    })),
    designs: designsJson.designs.map((d) => ({
      ...d,
      featured: FEATURED_IDS.includes(d.id),
      sort: Number(d.slug.match(/(\d+)$/)?.[1] || 0),
    })),
  };
}

/** What the shop needs on every page: collections, their subcategories and how many active designs each has. */
let catalog;

/**
 * Replaces the collections (called by lib/store.js). counts: [{ category, collection, subcollection, count }]
 * of active designs. Designs themselves are read in lib/designs.js, a group at a time.
 */
export function setCatalog({ collections, subcollections = [], counts }) {
  const count = (test) => counts.filter(test).reduce((sum, c) => sum + c.count, 0);
  catalog = {
    collections: [...collections]
      .sort((a, b) => (CATEGORY_ORDER[a.category] ?? 99) - (CATEGORY_ORDER[b.category] ?? 99) || (a.sort ?? 0) - (b.sort ?? 0))
      .map((c) => ({
        ...c,
        count: count((n) => n.category === c.category && n.collection === c.slug),
        subcollections: subcollections
          .filter((s) => s.category === c.category && s.collection === c.slug)
          .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.label.localeCompare(b.label, "sr"))
          .map((s, _, all) => {
            const slugs = [s.slug, ...all.filter((x) => x.parent === s.slug).map((x) => x.slug)]; // a theme counts its subcategories too
            return {
              slug: s.slug,
              label: s.label,
              sort: s.sort,
              parent: s.parent ?? null,
              count: count((n) => n.category === c.category && n.collection === c.slug && slugs.includes(n.subcollection)),
            };
          }),
      })),
  };
}

// ── The JSON catalogue (no database) ─────────────────────────────────────────

const cardOfJson = (d) => ({ ...d, path: `${d.category}/${d.collection}/${d.slug}`, thumb: null, alt: d.name });

/** Designs of data/designs.json in display order; used only when Supabase is not configured. */
export const JSON_DESIGNS = (() => {
  const { collections, designs } = jsonCatalog();
  const order = new Map(collections.map((c) => [`${c.category}/${c.slug}`, c.sort]));
  return designs
    .map(cardOfJson)
    .sort(
      (a, b) =>
        (CATEGORY_ORDER[a.category] ?? 99) - (CATEGORY_ORDER[b.category] ?? 99) ||
        order.get(`${a.category}/${a.collection}`) - order.get(`${b.category}/${b.collection}`) ||
        a.sort - b.sort ||
        a.name.localeCompare(b.name, "sr"),
    );
})();

/** The same answer as the database function catalog_designs, from the JSON catalogue. */
export function searchJsonDesigns({ category, collection, words = [], limit = PAGE_SIZE, offset = 0 } = {}) {
  const label = (d) => designsJson.collections.find((c) => c.category === d.category && c.slug === d.collection)?.label || "";
  const found = JSON_DESIGNS.filter(
    (d) =>
      (!category || d.category === category) &&
      (!collection || d.collection === collection) &&
      (!words.length || words.every((w) => fold(`${d.name} ${d.category.replace("-", " ")} ${label(d)}`).includes(w))),
  );
  return { items: found.slice(offset, offset + limit), total: found.length };
}

export const getJsonDesign = (id) => JSON_DESIGNS.find((d) => d.id === id) || null;

{
  const { collections, designs } = jsonCatalog();
  setCatalog({ collections, counts: designs.map((d) => ({ category: d.category, collection: d.collection, subcollection: null, count: 1 })) });
}

/** Collections of a category that have active designs; withEmpty: all of them (admin). */
export const getCollections = (category, { withEmpty = false } = {}) =>
  catalog.collections.filter((c) => c.category === category && (withEmpty || c.count > 0));

/** Themes of a collection with their subcategories, [{ slug, label, subs: [{ slug, label }] }]; only those with active designs. */
export function getThemes({ subcollections }) {
  const shown = subcollections.filter((s) => s.count > 0);
  const entry = ({ slug, label }) => ({ slug, label });
  return shown.filter((s) => !s.parent).map((t) => ({ ...entry(t), subs: shown.filter((s) => s.parent === t.slug).map(entry) }));
}

/** The collection of a category that has this theme: themes were once collections with their own address. */
export const collectionWithTheme = (category, theme) =>
  getCollections(category).find((c) => c.subcollections.some((s) => s.slug === theme && !s.parent)) || null;

export const getCollection = (category, slug, options) => getCollections(category, options).find((c) => c.slug === slug) || null;

/** Large homepage image, when it is active. */
export const HERO_DESIGN_ID = "tapete/cvetne/cvetna-tapeta-09";

/** Usual thumbnail of a category in listings, when it is active. */
export const CATEGORY_COVER_IDS = {
  tapete: "tapete/cvetne/cvetna-tapeta-09",
  "zidni-stikeri": "zidni-stikeri/soba/stiker-za-sobu-01",
};

// Old URLs from the original site, mapped to their new location.
// Old category ids used underscores; product ids came from the retired products.json seed.
export const LEGACY_CATEGORY_IDS = {
  tapete: "tapete",
  zidni_stikeri: "zidni-stikeri",
  izrada_nalepnica: "izrada-nalepnica",
};

const LEGACY_PRODUCT_IMAGES = {
  "tapeta-1": "/tapete/cvetne/cvetnaTapeta1.webp",
  "tapeta-2": "/tapete/decije/decijeTapete1.webp",
  "tapeta-3": "/tapete/3d/3Dtapete1.webp",
  "tapeta-4": "/tapete/cvetne/cvetnaTapeta2.webp",
  "tapeta-5": "/tapete/decije/decijeTapete2.webp",
  "tapeta-6": "/tapete/cvetne/cvetnaTapeta3.webp",
  "tapeta-7": "/tapete/3d/3Dtapete2.webp",
  "tapeta-8": "/tapete/grad/gradTapete1.webp",
  "tapeta-9": "/tapete/3d/3Dtapete3.webp",
  "tapeta-10": "/tapete/mermer/mermerTapete1.webp",
  "stiker-1": "/stikeri/decije/stikerDeca1.webp",
  "stiker-2": "/stikeri/soba/stikeriSoba1.webp",
};

const LEGACY_PRODUCT_PAGES = {
  "nalepnica-1": "/izrada-nalepnica",
};

/** Where a retired /product/{id} page went: { href } or { image } (the design with that picture), or null. */
export function legacyProduct(productId) {
  if (Object.hasOwn(LEGACY_PRODUCT_PAGES, productId)) return { href: LEGACY_PRODUCT_PAGES[productId] };
  return Object.hasOwn(LEGACY_PRODUCT_IMAGES, productId) ? { image: LEGACY_PRODUCT_IMAGES[productId] } : null;
}
