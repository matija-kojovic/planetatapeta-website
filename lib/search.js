// Text folding and catalogue query parameters, shared by the browser and the server.

/** Designs per group: the first page, every further group and the crawlable pages. */
export const PAGE_SIZE = 24;

/** Lowercase without diacritics, đ → dj; the same as fold_text() in the database. */
export const fold = (text) =>
  String(text ?? "")
    .toLowerCase()
    .replace(/đ/g, "dj")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

export const MAX_QUERY = 80;

/** The visitor's query as typed, trimmed and limited in length. */
export const cleanQuery = (value) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, MAX_QUERY) : "");

/** Folded words of a query; every word must be found. */
export const searchWords = (query) => [...new Set(fold(cleanQuery(query)).split(/[^\p{L}\p{N}-]+/u).filter(Boolean))].slice(0, 8);

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/**
 * The theme and subcategory an address (?tema=, ?pod=) really selects: { tema, pod }.
 * themes: getThemes() of the collection. What it does not have counts as absent.
 */
export function pickTheme(themes, { tema, pod }) {
  const theme = themes.find((t) => t.subs.some((s) => s.slug === pod)) || themes.find((t) => t.slug === tema || t.slug === pod);
  return { tema: theme?.slug || "", pod: theme?.subs.some((s) => s.slug === pod) ? pod : "" };
}

export const isSlug = (value) => typeof value === "string" && value.length <= 80 && SLUG.test(value);
