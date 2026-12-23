"use client";

import Image from "next/image";
import { useState } from "react";
import { useCart } from "@/components/CartProvider";
import { DEFAULT_STICKER_COLOR, DEFAULT_WALL_COLOR, WALL_COLORS } from "@/lib/colors";
import { isPrepared } from "@/lib/design-link";
import { formatRSD } from "@/lib/format";
import StickerInstallation, { AlreadyInCartNote, useProductInstallation } from "@/components/shop/StickerInstallation";
import { PRICING, calculatePrice, configurationKey, stickerSize, validateOptions } from "@/lib/pricing";
import DesignStage from "./DesignStage";
import { AddToCartBar, ChoiceGroup, ColorSwatches, ConfiguratorLayout, PriceBreakdown, Step } from "./fields";

const CATEGORY = "zidni-stikeri";
const FILTER_ID = "sticker-tint";

/** "#c8102e" → [0.78, 0.06, 0.18] */
const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/**
 * Turns a dark-on-light design into the chosen colour on a transparent background:
 * every pixel takes the colour, and its opacity follows how dark it was.
 */
function TintFilter({ hex }) {
  const [r, g, b] = channels(hex);
  const k = 1.25; // slightly more than 1, so anti-aliased ink reads as solid
  return (
    <svg width="0" height="0" className="absolute" aria-hidden="true" focusable="false">
      <filter id={FILTER_ID} colorInterpolationFilters="sRGB">
        <feColorMatrix
          type="matrix"
          result="tinted"
          values={`0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  ${-k * 0.2126} ${-k * 0.7152} ${-k * 0.0722} 0 ${k - 0.05}`}
        />
        {/* Keep the empty space around the image transparent. */}
        <feComposite in="tinted" in2="SourceAlpha" operator="in" />
      </filter>
    </svg>
  );
}

// Wall stickers: one of three fixed sizes on standard foil; single-colour designs can be printed in any foil colour.
// The wall colour only changes the preview.
// preview: the admin looks at a design; nothing can be added to a cart.
export default function StickerConfigurator({ design, href, intro, aside, preview = false }) {
  const rules = PRICING[CATEGORY];
  const { addItem } = useCart();
  const recolorable = Boolean(design.recolorable);

  const [size, setSize] = useState(rules.defaults.size);
  const [color, setColor] = useState(DEFAULT_STICKER_COLOR);
  const [wall, setWall] = useState(DEFAULT_WALL_COLOR);

  const { ok, options } = validateOptions(CATEGORY, recolorable ? { size, color } : { size });
  const installation = useProductInstallation(ok ? calculatePrice(CATEGORY, options) : null);
  const { price } = installation;
  const chosen = stickerSize({ size });
  const stickerHex = rules.colors.find((c) => c.id === color)?.hex;
  const wallHex = WALL_COLORS.find((c) => c.id === wall)?.hex;

  const handleAdd = () => {
    if (!ok) return false;
    return installation.add(() => addItem({ category: CATEGORY, designId: design.id, options, name: design.name, image: design.src, href }));
  };

  return (
    <ConfiguratorLayout
      intro={intro}
      aside={aside}
      media={
        <DesignStage
          design={design}
          width={chosen?.width || 0}
          height={chosen?.height || 0}
          caption="Stiker na zidu izabrane boje, u izabranoj veličini."
          renderPreview={(d) => (
            <>
              <div className="absolute inset-0" style={{ backgroundColor: wallHex }} aria-hidden="true" />
              {recolorable && stickerHex ? <TintFilter hex={stickerHex} /> : null}
              <Image
                src={d.src}
                alt=""
                fill
                sizes="(min-width: 1024px) 54vw, 92vw"
                unoptimized={isPrepared(d.src)}
                // Single-colour designs are recoloured; the others are multiplied onto the wall so their white background disappears.
                className={`object-contain p-[4%] ${recolorable ? "" : "mix-blend-multiply"}`}
                style={recolorable ? { filter: `url(#${FILTER_ID})` } : undefined}
              />
            </>
          )}
        />
      }
    >
      <ChoiceGroup
        step={1}
        legend="Veličina"
        name={`${CATEGORY}-size`}
        value={size}
        onChange={setSize}
        options={rules.sizes.map((z) => ({
          value: z.id,
          label: `${z.label}, ${z.width}\u00a0×\u00a0${z.height}\u00a0cm`,
          detail: formatRSD(z.price),
        }))}
        hint={`Folija: ${rules.material.toLowerCase()}.`}
      />

      {recolorable ? (
        <ColorSwatches step={2} legend="Boja stikera" name={`${CATEGORY}-color`} value={color} onChange={setColor} colors={rules.colors} />
      ) : null}

      <ColorSwatches
        step={recolorable ? 3 : 2}
        legend="Boja vašeg zida"
        name={`${CATEGORY}-wall`}
        value={wall}
        onChange={setWall}
        colors={WALL_COLORS}
        hint="Samo za pregled, da vidite kako stiker izgleda na vašem zidu."
      />

      {preview ? null : (
        <Step n={recolorable ? 4 : 3} legend="Ugradnja">
          <StickerInstallation {...installation.choice} />
        </Step>
      )}

      <div>
        <PriceBreakdown price={price} />
        <AlreadyInCartNote show={!preview && installation.alreadyInCart} />
      </div>
      {preview ? null : (
        <AddToCartBar price={price} onAdd={handleAdd} item={configurationKey(CATEGORY, design.id, options)} totalLabel={installation.totalLabel} totalSuffix={installation.totalSuffix} />
      )}
    </ConfiguratorLayout>
  );
}
