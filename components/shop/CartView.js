"use client";

import Link from "next/link";
import { TrashIcon } from "@/components/icons";
import { useEffect, useState } from "react";
import { FIXED_PRODUCT, linePricing, toPayload, useCart } from "@/components/CartProvider";
import { QuantityStepper } from "@/components/configurators/fields";
import { formatRSD } from "@/lib/format";
import { describeOptions, optionsLine, validateOptions } from "@/lib/pricing";
import { includedInstallation } from "@/lib/order-summary";
import CartThumb from "./CartThumb";
import PriceSummary from "./PriceSummary";
import StickerInstallation, { focusPlace } from "./StickerInstallation";

const CATEGORY_LABELS = {
  tapete: "Tapete",
  "zidni-stikeri": "Zidni stikeri",
  "izrada-nalepnica": "Izrada nalepnica",
  [FIXED_PRODUCT]: "Proizvod",
};

/** One line describing the configuration: "Klasik · 300 × 240 cm · 7,20 m² · Ugradnja: ne". */
function summary(item) {
  if (item.category === FIXED_PRODUCT) return "";
  const { ok, options } = validateOptions(item.category, item.options);
  if (!ok) return "";
  return optionsLine(describeOptions(item.category, options));
}

export function EmptyCart() {
  return (
    <div className="border-t border-ink pt-10">
      <p className="mb-6 text-[1.0625rem]">Korpa je prazna.</p>
      <Link href="/tapete" className="btn btn-primary">
        Pogledajte tapete
      </Link>
    </div>
  );
}

export function CartSkeleton() {
  return (
    <div className="grid gap-6" aria-busy="true" aria-label="Učitavanje korpe">
      {[0, 1].map((i) => (
        <div key={i} className="flex gap-5">
          <div className="skeleton size-22" />
          <div className="grid flex-1 content-start gap-2">
            <div className="skeleton h-5 w-1/2" />
            <div className="skeleton h-4 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Keys of the cart lines the server no longer offers (a design taken off the site, a deleted product). */
function useUnavailable(items, ready) {
  const [keys, setKeys] = useState(new Set());
  const signature = JSON.stringify(toPayload(items));
  useEffect(() => {
    if (!ready || !items.length) return;
    const controller = new AbortController();
    fetch("/api/orders/quote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: toPayload(items) }), signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (data) setKeys(new Set((data.errors || []).filter((e) => e.code === "unavailable").map((e) => items[e.index]?.key)));
      })
      .catch(() => {}); // The server checks again at checkout and when the order is sent.
    return () => controller.abort();
  }, [ready, signature]); // eslint-disable-line react-hooks/exhaustive-deps
  return keys;
}

export default function CartView() {
  const { items, ready, summary: prices, hasStickers, stickerInstallation, setStickerInstallation, setQuantity, removeItem, restoreItem } = useCart();
  const [removed, setRemoved] = useState(null);
  const [placeMissing, setPlaceMissing] = useState(false);

  const unavailable = useUnavailable(items, ready);

  if (!ready) return <CartSkeleton />;
  if (items.length === 0 && !removed) return <EmptyCart />;

  const invalid = items.filter((item) => linePricing(item) === null || unavailable.has(item.key));

  const remove = (item) => {
    const index = items.indexOf(item);
    setRemoved({ item, index, installation: removeItem(item.key) });
  };

  const handleContinue = (event) => {
    if (invalid.length) event.preventDefault();
    else if (stickerInstallation && !stickerInstallation.place) {
      event.preventDefault();
      setPlaceMissing(true);
      focusPlace();
    }
  };

  return (
    <div className="grid gap-7 lg:grid-cols-[minmax(0,8fr)_minmax(0,4fr)] lg:items-start lg:gap-12">
      <div>
        <div role="status">
          {removed ? (
            <p className="notice notice-quiet mb-6 flex flex-wrap items-center justify-between gap-3">
              <span>
                Uklonjeno iz korpe: {removed.item.name}.
                {removed.installation ? " Uklonjena je i ugradnja, jer u korpi više nema stikera." : ""}
              </span>
              <button
                type="button"
                className="font-semibold underline underline-offset-4"
                onClick={() => {
                  restoreItem(removed.item, removed.index, removed.installation);
                  setRemoved(null);
                }}
              >
                Vrati
              </button>
            </p>
          ) : null}
        </div>

        {items.length === 0 ? (
          <EmptyCart />
        ) : (
          <>
            <ul className="border-t border-ink">
              {items.map((item) => {
                const gone = unavailable.has(item.key);
                const pricing = linePricing(item);
                const unit = pricing ? pricing.total : null;
                const installation = pricing ? includedInstallation({ priceLines: pricing.lines, quantity: item.quantity }) : 0;
                const line = summary(item);
                return (
                  <li key={item.key} className="grid grid-cols-[5rem_minmax(0,1fr)] gap-x-4 gap-y-2.5 border-b border-line py-6 md:grid-cols-[7rem_minmax(0,1fr)_auto_8.125rem] md:gap-6">
                    <CartThumb item={item} />
                    <div className="min-w-0">
                      <h2 className="font-sans text-[1.0625rem] font-semibold leading-snug tracking-normal">
                        {item.href && !gone ? (
                          <Link href={item.href} className="no-underline hover:underline">
                            {item.name}
                          </Link>
                        ) : (
                          item.name
                        )}
                      </h2>
                      <p className="mt-0.5 text-[0.84375rem] text-ink-2">{CATEGORY_LABELS[item.category]}</p>
                      {line ? <p className="mt-2 text-[0.875rem] [overflow-wrap:anywhere]">{line}</p> : null}
                      {gone ? (
                        <p className="notice notice-error mt-3">Ovaj motiv više nije dostupan. Uklonite ga da biste nastavili; ostale stavke ostaju u korpi.</p>
                      ) : unit === null ? (
                        <p className="notice notice-error mt-3">Ova stavka više nije dostupna u izabranoj konfiguraciji. Uklonite je i podesite proizvod ponovo.</p>
                      ) : null}
                      <button type="button" className="-ml-1 mt-1.5 inline-flex min-h-9 items-center gap-1.5 px-1 text-[0.84375rem] font-medium text-error hover:bg-error-bg" onClick={() => remove(item)}>
                        <TrashIcon size={16} />
                        Ukloni
                      </button>
                    </div>
                    <div className="col-start-2 md:col-start-auto">
                      <QuantityStepper id={`qty-${item.key}`} label={`Količina: ${item.name}`} hideLabel value={item.quantity} onChange={(n) => setQuantity(item.key, n)} />
                    </div>
                    <p className="tabular col-start-2 md:col-start-auto md:text-right">
                      <b className="block font-semibold">{unit !== null ? formatRSD(unit * item.quantity) : "—"}</b>
                      {unit !== null ? <small className="block text-[0.78125rem] text-ink-2">{formatRSD(unit)} po komadu</small> : null}
                      {installation ? <small className="block text-[0.78125rem] text-ink-2">uključena ugradnja {formatRSD(installation)}</small> : null}
                    </p>
                  </li>
                );
              })}
            </ul>

            {hasStickers ? (
              <section aria-labelledby="ugradnja-stikera" className="mt-8">
                <h2 id="ugradnja-stikera" className="mb-3.5 text-[1.375rem] leading-tight">
                  Ugradnja stikera
                </h2>
                <StickerInstallation
                  value={stickerInstallation}
                  onChange={(next) => {
                    setPlaceMissing(false);
                    setStickerInstallation(next);
                  }}
                  showError={placeMissing}
                  note="Jedan dolazak za sve stikere iz korpe, bez obzira na broj komada."
                />
              </section>
            ) : null}
          </>
        )}
      </div>

      {items.length ? (
        <aside aria-labelledby="pregled">
          <div className="panel p-7 lg:sticky lg:top-6">
            <h2 id="pregled" className="text-[1.625rem] leading-tight">
              Pregled
            </h2>
            <PriceSummary summary={prices}>
              <div className="flex justify-between gap-4 py-1 text-[0.875rem] text-ink-2">
                <dt>Broj proizvoda</dt>
                <dd className="text-ink">{items.reduce((n, i) => n + i.quantity, 0)}</dd>
              </div>
            </PriceSummary>
            {invalid.length ? <p className="notice notice-error mt-4">Uklonite stavke koje nisu dostupne da biste nastavili.</p> : null}
            <Link
              href="/checkout"
              className="btn btn-primary btn-block mt-[1.375rem]"
              aria-disabled={invalid.length ? true : undefined}
              onClick={handleContinue}
            >
              Nastavite na porudžbinu
            </Link>
            <Link href="/tapete" className="link mx-auto mt-4 block w-fit">
              Nastavite kupovinu
            </Link>
            <p className="mt-3.5 text-center text-[0.84375rem] text-ink-2">Plaćanje nije online. Posle porudžbine javljamo vam se da potvrdimo detalje.</p>
          </div>
        </aside>
      ) : null}
    </div>
  );
}
