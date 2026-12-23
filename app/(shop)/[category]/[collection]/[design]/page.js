import { notFound, permanentRedirect } from "next/navigation";
import DesignPage, { designMetadata } from "@/components/shop/DesignPage";
import { notFoundMetadata } from "@/components/shop/NotFoundContent";
import { allDesigns, designHref, findDesign, getDesign } from "@/lib/catalog";
import { syncStore } from "@/lib/store";

// Unknown slugs get notFound() below; see app/(shop)/[category]/page.js for why dynamicParams stays on.

export async function generateStaticParams() {
  await syncStore();
  return allDesigns().map((d) => ({ category: d.category, collection: d.collection, design: d.slug }));
}

export async function generateMetadata({ params }) {
  await syncStore();
  const { category, collection, design } = await params;
  const found = findDesign(category, collection, design);
  return found ? designMetadata(found) : notFoundMetadata;
}

export default async function Page({ params }) {
  await syncStore();
  const { category, collection, design } = await params;
  const found = findDesign(category, collection, design);
  if (!found) {
    // A design's id is its first address, so after a rename or a move that address still leads to it.
    const moved = getDesign(`${category}/${collection}/${design}`);
    if (moved) permanentRedirect(designHref(moved));
    notFound();
  }
  return <DesignPage design={found} />;
}
