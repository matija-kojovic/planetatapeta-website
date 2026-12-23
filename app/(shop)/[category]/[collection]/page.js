import { notFound, permanentRedirect } from "next/navigation";
import DesignBrowser from "@/components/shop/DesignBrowser";
import { notFoundMetadata } from "@/components/shop/NotFoundContent";
import PageHeader from "@/components/shop/PageHeader";
import RateTable from "@/components/shop/RateTable";
import { collectionWithTheme, getCategory, getCollection, getCollections, getThemes } from "@/lib/catalog";
import { collectionHref } from "@/lib/design-link";
import { listMetadata, ogImage, readList, readListQuery } from "@/lib/design-list";
import { coverDesign } from "@/lib/designs";
import { priceTeaser } from "@/lib/pricing";
import { metaDescription } from "@/lib/format";
import { OPEN_GRAPH } from "@/lib/site";
import { syncCatalog } from "@/lib/store";

// Serves collection pages (/tapete/cvetne), rendered per request like the category page.

function resolve({ category, collection }) {
  const found = getCollection(category, collection);
  return found ? { collection: found, category: getCategory(category) } : null;
}

export async function generateMetadata({ params, searchParams }) {
  await syncCatalog();
  const match = resolve(await params);
  if (!match) return notFoundMetadata;
  const { category, collection } = match;
  const href = collectionHref(category.slug, collection.slug);
  const cover = await coverDesign(category.slug, collection.slug);
  return {
    description: metaDescription(collection.description, `${collection.count} dizajna, ${category.slug === "tapete" ? "štampa po meri" : "u tri veličine"}.`, category.summary),
    ...listMetadata({ title: collection.label, href, query: readListQuery(await searchParams) }),
    openGraph: {
      ...OPEN_GRAPH,
      title: `${collection.label} | PLANETATAPETA`,
      url: href,
      images: [ogImage(cover)],
    },
  };
}

export default async function CollectionPage({ params, searchParams }) {
  await syncCatalog();
  const address = await params;
  const match = resolve(address);
  if (!match) {
    // Themes such as /zidni-stikeri/sport were collections of their own.
    const home = collectionWithTheme(address.category, address.collection);
    if (home) permanentRedirect(`${collectionHref(address.category, home.slug)}?tema=${address.collection}`);
    notFound();
  }

  const { category, collection } = match;
  const themes = getThemes(collection);
  const list = await readList(await searchParams, { category: category.slug, collection: collection.slug, themes });
  if (!list.items.length && list.offset > 0) notFound();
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
          {collection.count} dizajna<span className="lg:hidden">, cena {priceTeaser(category.slug)}</span>. {category.slug === "tapete" ? "Izaberite dizajn da biste uneli mere i videli cenu." : "Izaberite dizajn, pa veličinu."}
        </p>
      </PageHeader>

      <DesignBrowser
        key={`${collection.slug}|${list.q}|${list.tema}|${list.offset}`}
        category={category.slug}
        categoryLabel={category.label}
        collections={getCollections(category.slug).map(({ slug, label, count }) => ({ slug, label, count }))}
        collection={collection.slug}
        themes={themes}
        price={priceTeaser(category.slug)}
        initial={list}
      />
    </>
  );
}
