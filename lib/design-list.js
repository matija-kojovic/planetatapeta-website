// What category and collection pages share: reading the list's address
// (?q=, ?pod=, ?strana=), its first group and its metadata.
import "server-only";
import { listDesigns } from "./designs.js";
import { PAGE_SIZE, cleanQuery, isSlug, searchWords } from "./search.js";

/** Anything that is not a valid value counts as absent. */
export function readListQuery(params = {}) {
  const page = /^[1-9]\d{0,3}$/.test(params.strana) ? Number(params.strana) : 1;
  return { q: cleanQuery(params.q), pod: isSlug(params.pod) ? params.pod : "", page };
}

/** Only what a card in the list shows. */
export const toCard = ({ id, name, category, collection, path, src, thumb, width, height }) => ({ id, name, category, collection, path, src, thumb, width, height });

/** The group a page starts with: { items, total, more, offset, q, pod }. */
export async function readList(params, { category, collection }) {
  const { q, pod, page } = readListQuery(params);
  const offset = (page - 1) * PAGE_SIZE;
  const words = searchWords(q);
  // A query of punctuation only cannot match anything.
  if (q && !words.length) return { items: [], total: 0, more: false, offset: 0, q, pod };
  const { items, total, more } = await listDesigns({ category, collection, subcollection: pod || undefined, words, offset });
  return { items: items.map(toCard), total, more, offset, q, pod };
}

/**
 * Pages of the whole list are indexed, each under its own address. Searches and
 * subcategory filters are not: they show the same designs in another order.
 */
export function listMetadata({ title, href, query: { q, pod, page } }) {
  if (q || pod) return { title, robots: { index: false, follow: true } };
  return page > 1
    ? { title: `${title}, strana ${page}`, alternates: { canonical: `${href}?strana=${page}` } }
    : { title, alternates: { canonical: href } };
}

/** Link preview picture. Prepared stickers are transparent, so their opaque thumbnail is used. */
export const ogImage = (design) => {
  if (!design) return { url: "/opengraph-image.jpg" };
  return design.thumb ? { url: design.thumb } : { url: design.src, width: design.width, height: design.height };
};
