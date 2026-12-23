"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { installationPlace, isSticker, priceSummary, stickerInstallationService } from "@/lib/order-summary";
import { CART_QUANTITY, calculatePrice, configurationKey, validateOptions } from "@/lib/pricing";

// The cart stores what the customer chose, never prices. Prices are derived
// from lib/pricing.js on every render (and recalculated by the server at
// checkout), so a stale or edited localStorage value cannot change a price.

const STORAGE_KEY = "planetatapeta-cart-v1";
// Sticker installation is one choice for the whole cart: null, or { place } (lib/order-summary.js).
const INSTALLATION_KEY = "planetatapeta-ugradnja-stikera-v1";
const LEGACY_KEY = "printshop_cart";
export const FIXED_PRODUCT = "proizvod";

const CartContext = createContext(null);

function readStoredCart() {
  try {
    localStorage.removeItem(LEGACY_KEY); // old format carried client-side prices
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    // Items saved before a product or option was retired (slike na platnu, sticker dimensions) no longer validate: drop them.
    return Array.isArray(parsed)
      ? parsed.filter((item) => item && typeof item.key === "string" && (item.category === FIXED_PRODUCT || validateOptions(item.category, item.options).ok))
      : [];
  } catch {
    return [];
  }
}

function readStoredInstallation() {
  try {
    const stored = JSON.parse(localStorage.getItem(INSTALLATION_KEY) || "null");
    return stored && typeof stored === "object" ? { place: installationPlace(stored.place)?.id || null } : null;
  } catch {
    return null;
  }
}

/** Unit price and price lines of a cart line, or null when its configuration is no longer valid. */
export function linePricing(item) {
  if (item.category === FIXED_PRODUCT) return Number.isInteger(item.displayPrice) ? { total: item.displayPrice, lines: [] } : null;
  const { ok, options } = validateOptions(item.category, item.options);
  return ok ? calculatePrice(item.category, options) : null;
}

export const linePrice = (item) => linePricing(item)?.total ?? null;

/** Only what the server needs to rebuild and price each line. */
export const toPayload = (items) =>
  items.map((item) =>
    item.category === FIXED_PRODUCT
      ? { category: FIXED_PRODUCT, productId: item.productId, quantity: item.quantity }
      : { category: item.category, designId: item.designId, options: item.options, quantity: item.quantity }
  );

const clampQuantity = (n) => Math.min(CART_QUANTITY.max, Math.max(CART_QUANTITY.min, Math.round(n) || 1));

export function CartProvider({ children }) {
  const [items, setItems] = useState([]);
  const [installation, setInstallation] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // localStorage only exists in the browser, so the stored cart is loaded after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setItems(readStoredCart());
    setInstallation(readStoredInstallation());
    setReady(true);
    const onStorage = (event) => {
      if (event.key === STORAGE_KEY) setItems(readStoredCart());
      if (event.key === INSTALLATION_KEY) setInstallation(readStoredInstallation());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // Storage full or blocked: the cart still works for this visit.
    }
  }, [items, ready]);

  // Without stickers there is nothing to install, whatever is stored.
  const hasStickers = items.some(isSticker);
  const stickerInstallation = hasStickers ? installation : null;

  useEffect(() => {
    if (!ready) return;
    try {
      if (installation) localStorage.setItem(INSTALLATION_KEY, JSON.stringify(installation));
      else localStorage.removeItem(INSTALLATION_KEY);
    } catch {
      // Same as above.
    }
  }, [installation, ready]);

  /** entry: { category, designId?, productId?, productCategory?, options, name, image, href, displayPrice? } */
  const addItem = useCallback((entry, quantity = 1) => {
    const key = configurationKey(entry.category, entry.designId || entry.productId, entry.options || {});
    setItems((current) => {
      const existing = current.find((item) => item.key === key);
      if (existing) {
        return current.map((item) => (item.key === key ? { ...item, ...entry, quantity: clampQuantity(item.quantity + quantity) } : item));
      }
      return [...current, { ...entry, key, quantity: clampQuantity(quantity) }];
    });
  }, []);

  const setQuantity = useCallback((key, quantity) => {
    setItems((current) => current.map((item) => (item.key === key ? { ...item, quantity: clampQuantity(quantity) } : item)));
  }, []);

  /** Removing the last sticker removes the installation too; the removed choice is returned so it can be restored. */
  const removeItem = useCallback(
    (key) => {
      setItems((current) => current.filter((item) => item.key !== key));
      if (!stickerInstallation || items.some((item) => isSticker(item) && item.key !== key)) return null;
      setInstallation(null);
      return stickerInstallation;
    },
    [items, stickerInstallation],
  );
  const restoreItem = useCallback((item, index, removedInstallation) => {
    if (removedInstallation) setInstallation((current) => current || removedInstallation);
    setItems((current) => (current.some((i) => i.key === item.key) ? current : [...current.slice(0, index), item, ...current.slice(index)]));
  }, []);
  const clear = useCallback(() => {
    setItems([]);
    setInstallation(null);
  }, []);

  const value = useMemo(() => {
    const count = items.reduce((sum, item) => sum + item.quantity, 0);
    const services = stickerInstallation ? [stickerInstallationService(stickerInstallation.place)] : [];
    const priced = items.map((item) => ({ quantity: item.quantity, priceLines: linePricing(item)?.lines || [], lineTotal: (linePrice(item) || 0) * item.quantity }));
    const total = [...priced.map((i) => i.lineTotal), ...services.map((s) => s.amount)].reduce((sum, n) => sum + n, 0);
    const summary = priceSummary({ items: priced, services, total });
    return { items, ready, count, summary, hasStickers, stickerInstallation, setStickerInstallation: setInstallation, addItem, setQuantity, removeItem, restoreItem, clear };
  }, [items, ready, hasStickers, stickerInstallation, addItem, setQuantity, removeItem, restoreItem, clear]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error("useCart must be used inside CartProvider");
  return context;
}
