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
 * The theme an address selects, or "". Older addresses may name a subcategory (?pod=),
 * which selects its theme. themes: getThemes() of the collection.
 */
export function pickTheme(themes, { tema, pod }) {
  const theme = themes.find((t) => t.slug === tema) || themes.find((t) => t.slug === pod || t.subs.includes(pod));
  return theme?.slug || "";
}

export const isSlug = (value) => typeof value === "string" && value.length <= 80 && SLUG.test(value);
