import { notFound } from "next/navigation";
import StickerPrintConfigurator from "@/components/configurators/StickerPrintConfigurator";
import Breadcrumbs from "@/components/shop/Breadcrumbs";
import DesignBrowser from "@/components/shop/DesignBrowser";
import FixedProducts from "@/components/shop/FixedProducts";
import JsonLd from "@/components/shop/JsonLd";
import { notFoundMetadata } from "@/components/shop/NotFoundContent";
import PageHeader from "@/components/shop/PageHeader";
import { ProductIntro, ProductSpec, SPEC } from "@/components/shop/ProductParts";
import RateTable from "@/components/shop/RateTable";
import { getCategory, getCollections } from "@/lib/catalog";
import { getContent } from "@/lib/db";
import { listMetadata, ogImage, readList, readListQuery } from "@/lib/design-list";
import { coverDesign } from "@/lib/designs";
import { priceTeaser } from "@/lib/pricing";
import { OPEN_GRAPH, absoluteUrl } from "@/lib/site";
import { syncStore } from "@/lib/store";

// Rendered per request: the search, subcategory and page number are in the address.
// The data behind it is cached (lib/store.js, lib/designs.js).

export async function generateMetadata({ params, searchParams }) {
  await syncStore();
  const category = getCategory((await params).category);
  if (!category) return notFoundMetadata;
  const cover = category.hasDesigns ? await coverDesign(category.slug) : null;
  return {
    description: category.metaDescription,
    ...listMetadata({ title: category.metaTitle, href: `/${category.slug}`, query: readListQuery(await searchParams) }),
    // A page-level openGraph replaces the root one, so the shared fields and the image are set here too.
    openGraph: { ...OPEN_GRAPH, title: `${category.label} | PLANETATAPETA`, url: `/${category.slug}`, images: [ogImage(cover)] },
  };
}

/** Sticker printing has no designs: the category page is its product page (A). */
function ProductSection({ category, email }) {
  const intro = <ProductIntro kicker="Štampa po meri" title={category.label} price={priceTeaser(category.slug)} intro={category.intro} />;
  const aside = <ProductSpec items={SPEC[category.slug]} />;
  return (
    <div className="page">
      <Breadcrumbs items={[{ label: category.label, href: `/${category.slug}` }]} />
      <div className="pt-5">
        <StickerPrintConfigurator email={email} intro={intro} aside={aside} />
      </div>
    </div>
  );
}

export default async function CategoryPage({ params, searchParams }) {
  await syncStore();
  const category = getCategory((await params).category);
  if (!category) notFound();
  const { contact } = getContent();
  const list = category.hasDesigns ? await readList(await searchParams, { category: category.slug }) : null;
  if (list && !list.items.length && list.offset > 0) notFound();

  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: category.label,
          description: category.summary,
          url: absoluteUrl(`/${category.slug}`),
        }}
      />
      {category.hasDesigns ? (
        <>
          <PageHeader
            crumbs={[{ label: category.label, href: `/${category.slug}` }]}
            title={category.label}
            intro={category.intro}
            aside={<RateTable category={category.slug} />}
            asideClassName="hidden lg:block"
          >
            {/* On phones the price list would push the designs down; one line stands in for it. */}
            <p className="tabular mt-4 text-[0.875rem] text-ink-2 lg:hidden">Cena {priceTeaser(category.slug)}.</p>
          </PageHeader>
          <DesignBrowser
            key={`${list.q}|${list.pod}|${list.offset}`}
            category={category.slug}
            categoryLabel={category.label}
            collections={getCollections(category.slug).map(({ slug, label }) => ({ slug, label }))}
            price={priceTeaser(category.slug)}
            initial={list}
          />
        </>
      ) : (
        <ProductSection category={category} email={contact.email} />
      )}

      <FixedProducts category={category.slug} />
    </>
  );
}
