import { formatRSD } from "@/lib/format";
import { PRICING, stickerSizePrice } from "@/lib/pricing";

/** Price list beside a catalogue heading (A), straight from the pricing rules. */
export function rateRows(category) {
  const rules = PRICING[category];
  switch (category) {
    case "tapete":
      return [
        ...rules.materials.map((m) => [m.label, `${formatRSD(m.pricePerM2)}/m²`]),
        ["Ugradnja", `${formatRSD(rules.installation.pricePerM2)}/m²`],
        [`Izlazak na teren, ispod ${rules.installation.smallJobBelowM2} m²`, formatRSD(rules.installation.smallJobFee)],
      ];
    case "zidni-stikeri":
      return rules.sizes.map((z) => [`${z.label}, ${z.width}\u00a0×\u00a0${z.height}\u00a0cm`, formatRSD(stickerSizePrice(z))]);
    default:
      return [];
  }
}

export default function RateTable({ category }) {
  return (
    <dl className="tabular border-t border-line">
      {rateRows(category).map(([label, value]) => (
        <div key={label} className="flex justify-between gap-4 border-b border-line py-2.5 text-[0.90625rem]">
          <dt className="text-ink-2">{label}</dt>
          <dd className="text-right font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
