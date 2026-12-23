import { notFound } from "next/navigation";
import DesignCard from "@/components/shop/DesignCard";
import CollectionChips from "@/components/shop/CollectionChips";
import { notFoundMetadata } from "@/components/shop/NotFoundContent";
import PageHeader from "@/components/shop/PageHeader";
import RateTable from "@/components/shop/RateTable";
import { collectionCover, collectionHref, getCategory, getCollection, getCollections, getDesigns } from "@/lib/catalog";
import { priceTeaser } from "@/lib/pricing";
import { metaDescription } from "@/lib/format";
import { OPEN_GRAPH } from "@/lib/site";
import { syncStore } from "@/lib/store";

// Serves collection pages (/tapete/cvetne).

// Unknown slugs get notFound() below; see app/(shop)/[category]/page.js for why dynamicParams stays on.

export async function generateStaticParams() {
  await syncStore();
  return ["tapete", "zidni-stikeri"].flatMap((category) => getCollections(category).map((c) => ({ category, collection: c.slug })));
}

function resolve({ category, collection }) {
  const found = getCollection(category, collection);
  return found ? { collection: found, category: getCategory(category) } : null;
}

export async function generateMetadata({ params }) {
  await syncStore();
  const match = resolve(await params);
  if (!match) return notFoundMetadata;
  const { category, collection } = match;
  const href = collectionHref(category.slug, collection.slug);
  const cover = collectionCover(category.slug, collection.slug);
  return {
    title: collection.label,
    description: metaDescription(collection.description, `${collection.count} dizajna, ${category.slug === "tapete" ? "štampa po meri" : "u tri veličine"}.`, category.summary),
    alternates: { canonical: href },
    openGraph: {
      ...OPEN_GRAPH,
      title: `${collection.label} | PLANETATAPETA`,
      url: href,
      images: cover ? [{ url: cover.src, width: cover.width, height: cover.height }] : ["/opengraph-image.jpg"],
    },
  };
}

export default async function CollectionPage({ params }) {
  await syncStore();
  const match = resolve(await params);
  if (!match) notFound();

  const { category, collection } = match;
  const designs = getDesigns(category.slug, collection.slug);
  return (
    <>
      <PageHeader
        crumbs={[
          { label: category.label, href: `/${category.slug}` },
          { label: collection.label, href: collectionHref(category.slug, collection.slug) },
        ]}
        title={collection.label}
        intro={collection.description}
        aside={<RateTable category={category.slug} />}
        asideClassName="hidden lg:block"
      >
        {/* On small screens the rate table would push the designs below the fold; a one-line price stands in for it. */}
        <p className="tabular mt-4 text-[0.875rem] text-ink-2">
          {designs.length} dizajna<span className="lg:hidden">, cena {priceTeaser(category.slug)}</span>. {category.slug === "tapete" ? "Izaberite dizajn da biste uneli mere i videli cenu." : "Izaberite dizajn, pa veličinu."}
        </p>
      </PageHeader>

      <CollectionChips category={category.slug} active={collection.slug} />
      <section aria-label="Dizajni" className="page pt-9">
        <ul className="grid grid-cols-2 gap-x-3.5 gap-y-7 lg:grid-cols-4 lg:gap-x-6 lg:gap-y-10">
          {designs.map((design, index) => (
            <li key={design.id}>
              <DesignCard design={design} meta={collection.label} price={priceTeaser(category.slug)} priority={index < 4} headingLevel="h2" />
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
