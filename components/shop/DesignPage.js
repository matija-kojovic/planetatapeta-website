import Link from "next/link";
import StickerConfigurator from "@/components/configurators/StickerConfigurator";
import WallConfigurator from "@/components/configurators/WallConfigurator";
import { collectionHref, designHref, getCategory, getCollection, getDesigns } from "@/lib/catalog";
import { ProductIntro, ProductSpec, SPEC } from "./ProductParts";
import SectionHead from "./SectionHead";
import { PRICING, priceTeaser, stickerSizePrice } from "@/lib/pricing";
import { absoluteUrl } from "@/lib/site";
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
    openGraph: { title: `${title} | PLANETATAPETA`, url: href, images: [{ url: design.src, width: design.width, height: design.height }] },
  };
}

// Everything is made to order and can always be ordered.
const IN_STOCK = "https://schema.org/InStock";

/** Accurate offer data only: per-m² unit price or the size price range. */
function offerFor(category) {
  if (category === "zidni-stikeri") {
    const prices = PRICING[category].sizes.map(stickerSizePrice);
    return {
      "@type": "AggregateOffer",
      priceCurrency: "RSD",
      lowPrice: Math.min(...prices),
      highPrice: Math.max(...prices),
      offerCount: prices.length,
      availability: IN_STOCK,
    };
  }
  const lowest = Math.min(...PRICING[category].materials.map((m) => m.pricePerM2));
  return {
    "@type": "Offer",
    priceCurrency: "RSD",
    price: lowest,
    availability: IN_STOCK,
    priceSpecification: { "@type": "UnitPriceSpecification", price: lowest, priceCurrency: "RSD", unitCode: "MTK", unitText: "m²" },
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
  const aside = <ProductSpec items={SPEC[category.slug]} />;

  const crumbs = [
    { label: category.label, href: `/${category.slug}` },
    { label: collection.label, href: collectionHref(category.slug, collection.slug) },
    { label: design.name, href },
  ];

  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Product",
          name: design.name,
          image: absoluteUrl(design.src),
          description: DESCRIPTIONS[category.slug](design.name),
          category: category.label,
          brand: { "@type": "Brand", name: "PLANETATAPETA" },
          offers: { ...offerFor(category.slug), url: absoluteUrl(href) },
        }}
      />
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
