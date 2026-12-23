import { CATEGORIES, allDesigns, collectionHref, designHref, getCollections } from "@/lib/catalog";
import { getProducts } from "@/lib/db";
import { absoluteUrl } from "@/lib/site";
import { syncStore } from "@/lib/store";

export default async function sitemap() {
  await syncStore();
  // No lastModified: the catalogue does not record when a design or collection was last changed.
  const entry = (path) => ({ url: absoluteUrl(path) });
  return [
    entry("/"),
    ...CATEGORIES.map((c) => entry(`/${c.slug}`)),
    ...["tapete", "zidni-stikeri"].flatMap((category) => getCollections(category).map((c) => entry(collectionHref(category, c.slug)))),
    ...allDesigns().map((d) => entry(designHref(d))),
    ...getProducts().map((p) => entry(`/product/${p.id}`)),
    entry("/contact"),
  ];
}
