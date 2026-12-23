import { CATEGORIES, getCollections } from "@/lib/catalog";
import { collectionHref } from "@/lib/design-link";
import { designPaths } from "@/lib/designs";
import { getProducts } from "@/lib/db";
import { absoluteUrl } from "@/lib/site";
import { syncCatalog } from "@/lib/store";

export default async function sitemap() {
  await syncCatalog();
  // No lastModified: the catalogue does not record when a design or collection was last changed.
  const entry = (path) => ({ url: absoluteUrl(path) });
  return [
    entry("/"),
    ...CATEGORIES.map((c) => entry(`/${c.slug}`)),
    ...["tapete", "zidni-stikeri"].flatMap((category) => getCollections(category).map((c) => entry(collectionHref(category, c.slug)))),
    ...(await designPaths()).map((path) => entry(`/${path}`)),
    ...getProducts().map((p) => entry(`/product/${p.id}`)),
    entry("/contact"),
  ];
}
