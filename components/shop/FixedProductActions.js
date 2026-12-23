"use client";

import { FIXED_PRODUCT, useCart } from "@/components/CartProvider";
import { AddToCartBar, PriceBreakdown } from "@/components/configurators/fields";
import { isSticker } from "@/lib/order-summary";
import StickerInstallation, { AlreadyInCartNote, useProductInstallation } from "./StickerInstallation";

const cartEntry = (product) => ({
  category: FIXED_PRODUCT,
  productId: product.id,
  productCategory: product.category,
  options: {},
  name: product.title,
  image: product.image || "",
  href: `/product/${product.id}`,
  displayPrice: product.price,
});

export default function FixedProductActions({ product }) {
  return isSticker(cartEntry(product)) ? <StickerActions product={product} /> : <PlainActions product={product} />;
}

function PlainActions({ product }) {
  const { addItem } = useCart();
  return (
    <AddToCartBar
      price={{ total: product.price, lines: [] }}
      onAdd={() => {
        addItem(cartEntry(product));
        return true;
      }}
    />
  );
}

/** A fixed-price wall sticker offers the same installation as the stickers from the catalogue. */
function StickerActions({ product }) {
  const { addItem } = useCart();
  const installation = useProductInstallation({ total: product.price, lines: [{ label: product.title, amount: product.price }] });
  return (
    <>
      <StickerInstallation {...installation.choice} />
      <div>
        <PriceBreakdown price={installation.price} />
        <AlreadyInCartNote show={installation.alreadyInCart} />
      </div>
      <AddToCartBar
        price={installation.price}
        onAdd={() => installation.add(() => addItem(cartEntry(product)))}
        item={product.id}
        totalLabel={installation.totalLabel}
        totalSuffix={installation.totalSuffix}
      />
    </>
  );
}
