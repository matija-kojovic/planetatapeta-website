import { notFound, permanentRedirect } from "next/navigation";
import DesignPage, { designMetadata } from "@/components/shop/DesignPage";
import { notFoundMetadata } from "@/components/shop/NotFoundContent";
import { getCollection } from "@/lib/catalog";
import { designHref } from "@/lib/design-link";
import { designById, designByPath, featuredDesigns } from "@/lib/designs";
import { syncCatalog } from "@/lib/store";

// Design pages are built on their first visit and then kept until an admin edit.
// Unknown and inactive designs get notFound() below. Not `dynamicParams = false`:
// with it, the on-demand revalidation after an admin edit fails (NoFallbackError)
// and turns every prerendered page of this route into a 404 until the next deploy.

export async function generateStaticParams() {
  await syncCatalog();
  return (await featuredDesigns()).map((d) => {
    const [category, collection, design] = d.path.split("/");
    return { category, collection, design };
  });
}

async function find(params) {
  const { category, collection, design } = await params;
  const path = `${category}/${collection}/${design}`;
  const found = await designByPath(path);
  return found && getCollection(found.category, found.collection) ? { design: found } : { path };
}

export async function generateMetadata({ params }) {
  await syncCatalog();
  const { design } = await find(params);
  return design ? designMetadata(design) : notFoundMetadata;
}

export default async function Page({ params }) {
  await syncCatalog();
  const { design, path } = await find(params);
  if (!design) {
    // A design's id is its first address, so designs moved before addresses became permanent are still found there.
    const moved = await designById(path);
    if (moved) permanentRedirect(designHref(moved));
    notFound();
  }
  return <DesignPage design={design} />;
}
