import Link from "next/link";
import StickerConfigurator from "@/components/configurators/StickerConfigurator";
import WallConfigurator from "@/components/configurators/WallConfigurator";
import { collectionHref, designHref, getCategory, getCollection, getDesigns } from "@/lib/catalog";
import { ProductIntro, ProductSpec, SPEC, stickerSpec } from "./ProductParts";
import SectionHead from "./SectionHead";
import { priceTeaser } from "@/lib/pricing";
import { OPEN_GRAPH, SITE_NAME, absoluteUrl } from "@/lib/site";
import Breadcrumbs from "./Breadcrumbs";
import DesignCard from "./DesignCard";
import JsonLd from "./JsonLd";

const DESCRIPTIONS = {
  tapete: (name) => `${name} je foto tapeta koju štampamo po meri vašeg zida. Izaberite materijal, unesite širinu i visinu i odmah vidite cenu.`,
  "zidni-stikeri": (name) => `${name} je dekorativni zidni stiker, u maloj, srednjoj ili velikoj veličini.`,
};

export function designMetadata(design) {
  const category = getCategory(design.category);
  const collection = getCollection(design.category, design.collection);
  const href = designHref(design);
  const title = `${design.name}, ${collection.label.toLowerCase()}`;
  return {
    title,
    description: DESCRIPTIONS[category.slug](design.name),
    alternates: { canonical: href },
    openGraph: { ...OPEN_GRAPH, title: `${title} | PLANETATAPETA`, url: href, images: [{ url: design.src, width: design.width, height: design.height }] },
  };
}

/**
 * Descriptive data only, no price: the total depends on the size and material the visitor picks,
 * and a single number here would pass for the price of the product. Without offers, review or
 * aggregateRating the page is not eligible for Google product rich results; that is intended.
 */
function productJsonLd(design, category, href) {
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: design.name,
    url: absoluteUrl(href),
    image: absoluteUrl(design.src),
    description: DESCRIPTIONS[category.slug](design.name),
    category: category.label,
    brand: { "@type": "Brand", name: SITE_NAME },
  };
}

export default function DesignPage({ design }) {
  const category = getCategory(design.category);
  const collection = getCollection(design.category, design.collection);
  const href = designHref(design);

  const siblings = getDesigns(design.category, design.collection);
  const index = siblings.findIndex((d) => d.id === design.id);
  const more = [1, 2, 3, 4].map((offset) => siblings[(index + offset) % siblings.length]).filter((d) => d.id !== design.id);

  const intro = (
    <ProductIntro kicker={collection.label} title={design.name} price={priceTeaser(category.slug)} intro={category.intro} />
  );
  const aside = <ProductSpec items={category.slug === "zidni-stikeri" ? stickerSpec(design) : SPEC[category.slug]} />;

  const crumbs = [
    { label: category.label, href: `/${category.slug}` },
    { label: collection.label, href: collectionHref(category.slug, collection.slug) },
    { label: design.name, href },
  ];

  return (
    <>
      <JsonLd data={productJsonLd(design, category, href)} />
      <div className="page">
        <Breadcrumbs items={crumbs} />
        <div className="pt-5">
          {category.slug === "zidni-stikeri" ? (
            <StickerConfigurator design={design} href={href} intro={intro} aside={aside} />
          ) : (
            <WallConfigurator design={design} href={href} intro={intro} aside={aside} />
          )}
        </div>
      </div>

      {more.length ? (
        <section aria-labelledby="jos" className="page mt-[4.5rem] lg:mt-28">
          <SectionHead id="jos" title={`Još iz kolekcije ${collection.label}`}>
            <Link href={collectionHref(category.slug, collection.slug)} className="link">
              Cela kolekcija
            </Link>
          </SectionHead>
          <ul className="grid grid-cols-2 gap-x-3.5 gap-y-7 lg:grid-cols-4 lg:gap-x-6 lg:gap-y-10">
            {more.map((d) => (
              <li key={d.id}>
                <DesignCard design={d} meta={collection.label} price={priceTeaser(category.slug)} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
