import Image from "next/image";
import { notFound, permanentRedirect } from "next/navigation";
import FixedProductActions from "@/components/shop/FixedProductActions";
import { notFoundMetadata } from "@/components/shop/NotFoundContent";
import PageHeader from "@/components/shop/PageHeader";
import { getCategory, legacyProduct } from "@/lib/catalog";
import { designHref } from "@/lib/design-link";
import { designByImage } from "@/lib/designs";
import { getProduct } from "@/lib/db";
import { formatRSD, metaDescription } from "@/lib/format";
import { syncStore } from "@/lib/store";

// /product/{id} serves fixed-price products from the admin, and permanently
// redirects the original site's product URLs to their new pages:
//   /product/tapeta-3, /product/stiker-1, ...      (retired seed products)
//   /product/tapeta?img=/tapete/3d/3Dtapete1.webp   (old configurator links)

const LEGACY_CONFIGURATORS = { tapeta: "/tapete", stiker: "/zidni-stikeri", "slika-na-platnu": "/" };

export async function generateMetadata({ params }) {
  await syncStore();
  const product = getProduct((await params).productId);
  if (!product) return notFoundMetadata;
  return {
    title: product.title,
    description: metaDescription(product.description || `${product.title}, ${formatRSD(product.price)}.`),
    alternates: { canonical: `/product/${product.id}` },
  };
}

export default async function ProductPage({ params, searchParams }) {
  await syncStore();
  const { productId } = await params;

  if (LEGACY_CONFIGURATORS[productId]) {
    const img = (await searchParams).img;
    const design = typeof img === "string" ? await designByImage(img) : null;
    permanentRedirect(design ? designHref(design) : LEGACY_CONFIGURATORS[productId]);
  }

  const product = getProduct(productId);
  if (!product) {
    const legacy = legacyProduct(productId);
    if (legacy?.href) permanentRedirect(legacy.href);
    const design = legacy ? await designByImage(legacy.image) : null;
    if (design) permanentRedirect(designHref(design));
    notFound();
  }

  const category = getCategory(product.category);
  return (
    <>
      <PageHeader
        size="section"
        crumbs={[
          ...(category ? [{ label: category.label, href: `/${category.slug}` }] : []),
          { label: product.title, href: `/product/${product.id}` },
        ]}
        title={product.title}
      />
      <div className="page grid gap-10 lg:grid-cols-12 lg:gap-14">
        <div className="board !aspect-[5/4] lg:col-span-7">
          {product.image ? <Image src={product.image} alt={product.title} width={1000} height={800} unoptimized priority /> : null}
        </div>
        <div className="grid content-start gap-6 lg:col-span-5">
          {product.description ? <p className="t-lead measure text-ink-2">{product.description}</p> : null}
          <p className="tabular font-display text-[2rem]">{formatRSD(product.price)}</p>
          <FixedProductActions product={{ id: product.id, title: product.title, category: product.category, price: product.price, image: product.image }} />
        </div>
      </div>
    </>
  );
}
