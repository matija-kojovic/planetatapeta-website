// Product catalog: categories, design collections and designs.
//
// Categories are fixed in code. Collections and designs come from the store
// (Supabase or data/designs.json): lib/store.js puts them here with setCatalog()
// before a page renders, so the getters below stay synchronous.
// Server-side module; client components receive the data they need as props.
import designsJson from "../data/designs.json" with { type: "json" };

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
      "u-boji": "Jednobojni stikeri koje štampamo u boji po vašem izboru, na zidu vaše boje.",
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

let catalog;

/** Replaces the collections and designs (called by lib/store.js). Collections without designs are kept for the admin. */
export function setCatalog({ collections, designs }) {
  const collectionOrder = new Map(collections.map((c) => [`${c.category}/${c.slug}`, c.sort ?? 0]));
  const sorted = [...designs].sort(
    (a, b) =>
      (CATEGORY_ORDER[a.category] ?? 99) - (CATEGORY_ORDER[b.category] ?? 99) ||
      (collectionOrder.get(`${a.category}/${a.collection}`) ?? 0) - (collectionOrder.get(`${b.category}/${b.collection}`) ?? 0) ||
      (a.sort ?? 0) - (b.sort ?? 0) ||
      a.name.localeCompare(b.name, "sr"),
  );
  const counts = new Map();
  for (const d of sorted) counts.set(`${d.category}/${d.collection}`, (counts.get(`${d.category}/${d.collection}`) || 0) + 1);
  catalog = {
    collections: [...collections]
      .sort((a, b) => (CATEGORY_ORDER[a.category] ?? 99) - (CATEGORY_ORDER[b.category] ?? 99) || (a.sort ?? 0) - (b.sort ?? 0))
      .map((c) => ({ ...c, count: counts.get(`${c.category}/${c.slug}`) || 0 })),
    designs: sorted,
  };
}

setCatalog(jsonCatalog());

/** Collections of a category that have designs; withEmpty: all of them (admin). */
export const getCollections = (category, { withEmpty = false } = {}) =>
  catalog.collections.filter((c) => c.category === category && (withEmpty || c.count > 0));

export const getCollection = (category, slug, options) => getCollections(category, options).find((c) => c.slug === slug) || null;

export const getDesigns = (category, collection) =>
  catalog.designs.filter((d) => d.category === category && (!collection || d.collection === collection));

export const getDesign = (id) => catalog.designs.find((d) => d.id === id) || null;

export const findDesign = (category, collection, slug) =>
  catalog.designs.find((d) => d.category === category && d.collection === collection && d.slug === slug) || null;

// Design srcs carry a ?v= content version; compare the file path only.
export const findDesignBySrc = (src) => catalog.designs.find((d) => d.src.split("?")[0] === src) || null;

export const allDesigns = () => catalog.designs;

/** Public URL of a design's detail page. */
export function designHref(design) {
  return `/${design.category}/${design.collection}/${design.slug}`;
}

export const collectionHref = (category, collection) => `/${category}/${collection}`;

/** Representative cover image for a collection (first design). */
export const collectionCover = (category, collection) => getDesigns(category, collection)[0] || null;

/** Designs marked "istaknuto" in the admin, for the homepage. */
export const featuredDesigns = () => catalog.designs.filter((d) => d.featured);

const HERO_DESIGN_ID = "tapete/cvetne/cvetna-tapeta-09";

/** Large homepage image: the usual one, else the first featured wallpaper, else any design. */
export const heroDesign = () =>
  getDesign(HERO_DESIGN_ID) || featuredDesigns().find((d) => d.category === "tapete") || catalog.designs[0] || null;

const CATEGORY_COVER_IDS = {
  tapete: "tapete/cvetne/cvetna-tapeta-09",
  "zidni-stikeri": "zidni-stikeri/soba/stiker-za-sobu-01",
};

/** Thumbnail shown for a category in listings: the usual design, else its first featured or first design. */
export const categoryCover = (category) =>
  getDesign(CATEGORY_COVER_IDS[category]) ||
  featuredDesigns().find((d) => d.category === category) ||
  catalog.designs.find((d) => d.category === category) ||
  null;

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

/** New URL for a retired /product/{id} page, or null if the id was never a catalog product. */
export function legacyProductHref(productId) {
  if (LEGACY_PRODUCT_PAGES[productId]) return LEGACY_PRODUCT_PAGES[productId];
  const design = LEGACY_PRODUCT_IMAGES[productId] && findDesignBySrc(LEGACY_PRODUCT_IMAGES[productId]);
  return design ? designHref(design) : null;
}
