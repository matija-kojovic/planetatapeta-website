// Sticker installation and the price summary of a cart or an order.
//
// Installing wall stickers is a service for the whole order: one visit, one fee, whatever the
// number of stickers. It is kept apart from the items and from wallpaper installation, which is
// part of each wallpaper's own price (lib/pricing.js). Used by the cart in the browser and by the
// server (quote, order, e-mails, admin), so the wording and the amounts are the same everywhere.
import { PRICING } from "./pricing.js";

export const STICKER_CATEGORY = "zidni-stikeri";

/** A wall sticker from the catalogue, or a fixed-price product the admin added to that category (`productCategory`). */
export const isSticker = (item) => item?.category === STICKER_CATEGORY || item?.productCategory === STICKER_CATEGORY;

export const STICKER_INSTALLATION = "ugradnja-stikera";
export const STICKER_INSTALLATION_LABEL = "Ugradnja stikera — jedan dolazak";
export const TRAVEL_SUFFIX = "+ putni troškovi po dogovoru";
const TRAVEL_NOTE = "Putni troškovi za ugradnju van Beograda dogovaraju se naknadno i nisu u zbiru.";

export const INSTALLATION_PLACES = [
  { id: "beograd", label: "Beograd", travel: false },
  { id: "van-beograda", label: "Van Beograda", travel: true },
];

export const installationPlace = (id) => INSTALLATION_PLACES.find((p) => p.id === id) || null;

/** The service as stored in an order. `place` may still be unknown while the customer is choosing. */
export function stickerInstallationService(place) {
  const chosen = installationPlace(place);
  return {
    type: STICKER_INSTALLATION,
    label: STICKER_INSTALLATION_LABEL,
    place: chosen?.id || null,
    placeLabel: chosen?.label || "",
    visits: 1,
    amount: PRICING[STICKER_CATEGORY].installation.feePerVisit,
    travelByAgreement: Boolean(chosen?.travel),
  };
}

export const stickerInstallationOf = (order) => (Array.isArray(order?.services) ? order.services.find((s) => s?.type === STICKER_INSTALLATION) : null) || null;

/** Wallpaper installation inside one line's total (0 for other products and for orders saved before it was marked). */
export const includedInstallation = (item) =>
  (Array.isArray(item?.priceLines) ? item.priceLines : []).reduce((sum, l) => sum + (l.kind === "installation" ? l.amount : 0), 0) * (item?.quantity || 0);

/**
 * What to show around a total. Amounts come from the given items and services, never from
 * current prices, so a saved order keeps its own.
 * rows is empty when nothing but products is ordered.
 */
export function priceSummary({ items = [], services = [], total = 0 }) {
  const wallpaper = items.reduce((sum, item) => sum + includedInstallation(item), 0);
  const stickers = stickerInstallationOf({ services });
  const rows = [];
  if (wallpaper || stickers) {
    rows.push({ label: wallpaper ? "Proizvodi bez ugradnje" : "Proizvodi", amount: total - wallpaper - (stickers?.amount || 0) });
    if (wallpaper) rows.push({ label: "Ugradnja tapeta", amount: wallpaper });
    if (stickers) rows.push({ label: stickers.label, detail: stickers.placeLabel || "Mesto nije izabrano", amount: stickers.amount });
  }
  const travel = Boolean(stickers?.travelByAgreement);
  return {
    rows,
    total,
    // The sum is not final while travel costs, or the place that decides them, are unknown.
    totalLabel: travel || (stickers && !stickers.place) ? "Poznati zbir" : "Ukupno",
    totalSuffix: travel ? TRAVEL_SUFFIX : "",
    travelNote: travel || wallpaper ? TRAVEL_NOTE : "",
  };
}

/**
 * Identifies the calculation a customer saw. The order API compares it with its own calculation
 * and asks for a new confirmation when a price or a service differs. It never sets a price.
 */
export const confirmationKey = ({ items, services, total }) =>
  JSON.stringify([
    items.map((i) => [i.category, i.designId || i.productId || null, i.quantity, i.unitPrice, i.priceLines.map((l) => l.amount)]),
    services.map((s) => [s.type, s.place, s.amount]),
    total,
  ]);
