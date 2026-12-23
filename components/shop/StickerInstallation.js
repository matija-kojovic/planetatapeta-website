"use client";

import { useState } from "react";
import { useCart } from "@/components/CartProvider";
import { ChoiceGroup, Toggle } from "@/components/configurators/fields";
import { formatRSD } from "@/lib/format";
import { INSTALLATION_PLACES, TRAVEL_SUFFIX, priceSummary, stickerInstallationService } from "@/lib/order-summary";
import { PRICING } from "@/lib/pricing";

export const PLACE_FIELD = "ugradnja_mesto";
export const PLACE_ERROR = "Izaberite mesto ugradnje";

/** Moves to the place choice once it is on the page and marked as missing. */
export const focusPlace = () => requestAnimationFrame(() => document.getElementById(PLACE_FIELD)?.focus());

/**
 * The one choice of sticker installation, used on the product page, in the cart and at checkout.
 * value: null (not wanted) or { place }. fee: the server's amount, when it is newer than the page's.
 */
export default function StickerInstallation({ value, onChange, note, showError, fee = PRICING["zidni-stikeri"].installation.feePerVisit }) {
  return (
    <div className="grid gap-4">
      <Toggle label="Želim ugradnju" hint={`Ugradnja — ${formatRSD(fee)} po dolasku. ${note}`} checked={Boolean(value)} onChange={(on) => onChange(on ? { place: null } : null)} />
      {value ? (
        <ChoiceGroup
          id={PLACE_FIELD}
          legend="Mesto ugradnje"
          name={PLACE_FIELD}
          value={value.place}
          onChange={(place) => onChange({ place })}
          columns={2}
          options={INSTALLATION_PLACES.map((p) => ({ value: p.id, label: p.label, hint: `${formatRSD(fee)} po dolasku${p.travel ? ` ${TRAVEL_SUFFIX}` : ""}` }))}
          error={showError && !value.place ? PLACE_ERROR : undefined}
        />
      ) : null}
    </div>
  );
}

/**
 * The choice on a product page. Before the first sticker is in the cart it belongs to that page and
 * is saved with the sticker; afterwards the page shows and changes the cart's one shared choice.
 */
export function useProductInstallation(productPrice) {
  const { hasStickers, stickerInstallation, setStickerInstallation } = useCart();
  const [draft, setDraft] = useState(null);
  const [placeMissing, setPlaceMissing] = useState(false);
  const installation = hasStickers ? stickerInstallation : draft;
  const alreadyInCart = hasStickers && Boolean(installation);
  // The fee is shown with the sticker that brings it in; for the next ones it is already in the cart.
  const service = installation && !alreadyInCart ? stickerInstallationService(installation.place) : null;
  const price =
    productPrice && service ? { total: productPrice.total + service.amount, lines: [...productPrice.lines, { label: service.label, amount: service.amount }] } : productPrice;
  const { totalLabel, totalSuffix } = priceSummary({ services: service ? [service] : [], total: price?.total });

  return {
    price,
    totalLabel,
    totalSuffix,
    alreadyInCart,
    /** Adds the product, or asks for the missing place. Returns whether it was added. */
    add(addProduct) {
      if (installation && !installation.place) {
        setPlaceMissing(true);
        focusPlace();
        return false;
      }
      addProduct();
      if (!hasStickers) setStickerInstallation(draft);
      return true;
    },
    choice: {
      value: installation,
      onChange(next) {
        setPlaceMissing(false);
        (hasStickers ? setStickerInstallation : setDraft)(next);
      },
      showError: placeMissing,
      note: alreadyInCart
        ? "Već je u korpi, ne naplaćuje se ponovo. Izbor važi za sve stikere."
        : `Jedan dolazak za sve stikere iz ${hasStickers ? "korpe" : "porudžbine"}.`,
    },
  };
}

/** Under the price lines, once the fee is no longer one of them. */
export function AlreadyInCartNote({ show }) {
  return show ? <p className="mt-1.5 text-[0.875rem] text-ink-2">Ugradnja je već u korpi: jedan dolazak za sve stikere.</p> : null;
}
