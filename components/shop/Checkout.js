"use client";

import Link from "next/link";
import CartThumb from "./CartThumb";
import { EditIcon } from "@/components/icons";
import { useEffect, useRef, useState } from "react";
import { FIXED_PRODUCT, useCart } from "@/components/CartProvider";
import { Toggle } from "@/components/configurators/fields";
import { formatRSD } from "@/lib/format";
import { optionsLine } from "@/lib/pricing";
import { SITE_NAME } from "@/lib/site";
import { validateCustomer, validateInstallationAddress } from "@/lib/validation";
import { CartSkeleton, EmptyCart } from "./CartView";
import PriceSummary from "./PriceSummary";
import StickerInstallation, { PLACE_ERROR, PLACE_FIELD } from "./StickerInstallation";
import FormField, { ErrorSummary, Honeypot, RequiredNote } from "./FormField";

const LABELS = {
  ime_prezime: "Ime i prezime",
  email: "E-adresa",
  telefon: "Telefon",
  adresa: "Ulica i broj",
  postanski_broj: "Poštanski broj",
  grad: "Mesto",
  napomena: "Napomena",
  ugradnja_adresa: "Ulica i broj",
  ugradnja_postanski_broj: "Poštanski broj",
  ugradnja_grad: "Mesto",
};

/** In the error summary, the installation fields need names of their own. */
const SUMMARY_LABELS = { ...LABELS, [PLACE_FIELD]: "Ugradnja", ugradnja_adresa: "Ulica i broj za ugradnju", ugradnja_postanski_broj: "Poštanski broj za ugradnju", ugradnja_grad: "Mesto za ugradnju" };

const EMPTY = { ime_prezime: "", email: "", telefon: "", adresa: "", postanski_broj: "", grad: "", napomena: "", ugradnja_adresa: "", ugradnja_postanski_broj: "", ugradnja_grad: "" };

/** A question, not an error: the customer knows whether a town belongs to Belgrade. */
function placeQuestion(place, town) {
  if (!place || !town) return "";
  const belgrade = /beograd|београд|belgrade/i.test(town);
  if (place === "beograd" && !belgrade) return `Ako „${town}“ nije u Beogradu, izaberite „Van Beograda“.`;
  if (place === "van-beograda" && belgrade) return "Ako je ugradnja u Beogradu, izaberite „Beograd“.";
  return "";
}

/** Only what the server needs to rebuild and price each line. */
const toPayload = (items) =>
  items.map((item) =>
    item.category === FIXED_PRODUCT
      ? { category: FIXED_PRODUCT, productId: item.productId, quantity: item.quantity }
      : { category: item.category, designId: item.designId, options: item.options, quantity: item.quantity }
  );

function OrderSummary({ quote, items }) {
  if (quote.status === "loading") {
    return (
      <div className="grid gap-3" aria-busy="true">
        <div className="skeleton h-5 w-2/3" />
        <div className="skeleton h-5 w-1/2" />
        <div className="skeleton h-8 w-1/3" />
      </div>
    );
  }
  if (quote.status === "error") {
    return (
      <div className="notice notice-error grid gap-2" role="alert">
        <p>{quote.message}</p>
        <Link href="/cart" className="font-semibold underline underline-offset-4">
          Vratite se u korpu
        </Link>
      </div>
    );
  }
  return (
    <>
      <ul>
        {quote.items.map((item, i) => (
          <li key={i} className="grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-3.5 border-b border-line py-3 text-[0.875rem]">
            {items[i] ? <CartThumb item={items[i]} className="!p-1.5" /> : <span />}
            <span className="min-w-0">
              <b className="block font-semibold">{item.name}</b>
              <small className="block text-[0.8125rem] text-ink-2">
                {optionsLine(item.details) || item.categoryLabel} · {item.quantity} kom
              </small>
            </span>
            <span className="tabular whitespace-nowrap">{formatRSD(item.lineTotal)}</span>
          </li>
        ))}
      </ul>
      <PriceSummary summary={quote.summary} />
      <p className="mt-2.5 text-[0.8125rem] text-ink-2">Cene su izračunate za izabrane mere i opcije.</p>
    </>
  );
}

function Success({ order, email, phone }) {
  return (
    <div className="max-w-[42.5rem] pb-6">
      <p className="t-lead">Javićemo vam se na broj {phone} da potvrdimo detalje porudžbine, dostavu i ugradnju, ako ste je izabrali.</p>
      <dl className="mt-8 grid gap-1 border-t border-ink pt-5">
        <dt className="t-label">Broj porudžbine</dt>
        <dd className="tabular font-display text-[2.25rem] leading-tight">{order.id}</dd>
      </dl>
      <div className="max-w-[26rem]">
        <PriceSummary summary={order.summary} />
      </div>
      <p className="mt-5 text-ink-2">
        Ako šaljete svoju fotografiju ili pripremu za štampu, pošaljite je na{" "}
        <a className="link" href={`mailto:${email}?subject=${encodeURIComponent(`Porudžbina ${order.id}`)}`}>
          {email}
        </a>{" "}
        i navedite broj porudžbine.
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link href="/" className="btn btn-primary">
          Nazad na početnu
        </Link>
        <Link href="/tapete" className="btn btn-secondary">
          Pogledajte tapete
        </Link>
      </div>
    </div>
  );
}

export default function Checkout({ contactEmail }) {
  const { items, ready, clear, hasStickers, stickerInstallation, setStickerInstallation } = useCart();
  const [values, setValues] = useState(EMPTY);
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [sameAddress, setSameAddress] = useState(true);
  const [honeypot, setHoneypot] = useState("");
  const [state, setState] = useState({ status: "idle" });
  const [quoteResult, setQuoteResult] = useState(null);
  const summaryRef = useRef(null);
  const headingRef = useRef(null);
  const changedRef = useRef(null);
  const cartSignature = JSON.stringify({ items: toPayload(items), stickerInstallation });
  // A quote belongs to the cart it was requested for; while the cart changes, it is loading.
  const quote = quoteResult?.signature === cartSignature ? quoteResult : { status: "loading" };

  useEffect(() => {
    if (!ready || items.length === 0) return;
    const controller = new AbortController();
    const setQuote = (result) => setQuoteResult({ ...result, signature: cartSignature });
    fetch("/api/orders/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: cartSignature,
      signal: controller.signal,
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.ok) setQuote({ ...data, status: "ready" });
        else setQuote({ status: "error", message: data.errors?.[0]?.message || data.error || "Korpa sadrži neispravne stavke." });
      })
      .catch((error) => {
        if (error.name !== "AbortError") setQuote({ status: "error", message: "Pregled porudžbine nije učitan. Proverite vezu i osvežite stranicu." });
      });
    return () => controller.abort();
  }, [ready, cartSignature]); // eslint-disable-line react-hooks/exhaustive-deps

  // The form is gone after a successful order, so focus moves to the confirmation heading, which announces it.
  useEffect(() => {
    if (state.status !== "success") return;
    document.title = `Porudžbina je poslata | ${SITE_NAME}`;
    window.scrollTo({ top: 0 });
    headingRef.current?.focus({ preventScroll: true });
  }, [state.status]);

  // The new calculation came with the refusal, so the notice belongs to that calculation only.
  const changed = state.status === "changed" && state.signature === cartSignature ? state : null;
  useEffect(() => {
    if (changed) changedRef.current?.focus();
  }, [changed]);

  const customer = validateCustomer(values);
  const separateAddress = Boolean(stickerInstallation) && !sameAddress;
  const address = separateAddress ? validateInstallationAddress(values) : { ok: true, values: {}, errors: {} };
  const placeMissing = Boolean(stickerInstallation) && !stickerInstallation.place;
  const validation = {
    ok: customer.ok && address.ok && !placeMissing,
    errors: { ...customer.errors, ...(placeMissing ? { [PLACE_FIELD]: PLACE_ERROR } : {}), ...address.errors },
  };
  const question = placeQuestion(stickerInstallation?.place, (separateAddress ? values.ugradnja_grad : values.grad).trim());
  // An empty field left by tabbing past is not an error yet; it becomes one on submit.
  const errorFor = (field) => ((submitted || (touched[field] && values[field].trim())) && validation.errors[field]) || undefined;
  const update = (field) => (event) => setValues((v) => ({ ...v, [field]: event.target.value }));
  const blur = (field) => () => setTouched((t) => ({ ...t, [field]: true }));

  // The page heading follows the state, so the confirmation is not titled "Podaci za dostavu".
  const heading = (text, label) => (
    <div className="mb-8 mt-3">
      {label ? <p id="heading-label" className="t-label mb-2.5">{label}</p> : null}
      <h1 ref={headingRef} tabIndex={-1} aria-describedby={label ? "heading-label" : undefined} className="t-section outline-none">
        {text}
      </h1>
    </div>
  );
  if (state.status === "success") {
    return (
      <>
        {heading(`Hvala, ${values.ime_prezime.trim().split(/\s+/)[0]}.`, "Porudžbina je poslata")}
        <Success order={state.order} email={contactEmail} phone={values.telefon} />
      </>
    );
  }
  if (!ready || items.length === 0) {
    return (
      <>
        {heading("Porudžbina")}
        {ready ? <EmptyCart /> : <CartSkeleton />}
      </>
    );
  }

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (state.status === "submitting") return;
    setSubmitted(true);
    if (!validation.ok) {
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    if (quote.status !== "ready") return;

    setState({ status: "submitting" });
    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer: customer.values,
          items: toPayload(items),
          stickerInstallation: stickerInstallation ? { ...stickerInstallation, sameAddress, ...address.values } : null,
          confirmation: quote.confirmation,
          website: honeypot,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        clear();
        setState({ status: "success", order: data.order });
        return;
      }
      if (response.status === 409 && data.quote?.ok) {
        setQuoteResult({ ...data.quote, status: "ready", signature: cartSignature });
        setState({ status: "changed", signature: cartSignature, before: quote.total, after: data.quote.total });
        return;
      }
      setState({ status: "error", message: data.error || "Porudžbina nije poslata. Pokušajte ponovo." });
    } catch {
      setState({ status: "error", message: "Nema veze sa serverom. Proverite internet vezu i pokušajte ponovo." });
    }
  };

  const fieldProps = (field) => ({ id: field, label: LABELS[field], value: values[field], onChange: update(field), onBlur: blur(field), error: errorFor(field) });

  return (
    <>
      {heading("Porudžbina")}
      <div className="grid gap-7 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-start lg:gap-14">
        <form className="grid content-start" onSubmit={handleSubmit} noValidate>
          {submitted && !validation.ok ? (
            <div className="mb-5">
              <ErrorSummary errors={validation.errors} labels={SUMMARY_LABELS} summaryRef={summaryRef} />
            </div>
          ) : null}

          <fieldset className="form-step">
            <legend>
              <span className="step-n">1</span>Kontakt
            </legend>
            <div className="grid gap-1">
              <div className="mb-3">
                <RequiredNote />
              </div>
              <FormField {...fieldProps("ime_prezime")} autoComplete="name" required />
              <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
                <FormField {...fieldProps("email")} type="email" autoComplete="email" inputMode="email" required />
                <FormField {...fieldProps("telefon")} type="tel" autoComplete="tel" required hint="Za potvrdu porudžbine." />
              </div>
            </div>
          </fieldset>

          <fieldset className="form-step">
            <legend>
              <span className="step-n">2</span>Adresa za dostavu
            </legend>
            <div className="grid gap-1">
              <FormField {...fieldProps("adresa")} autoComplete="street-address" required />
              <div className="grid gap-x-4 gap-y-1 sm:grid-cols-[12rem_1fr]">
                <FormField {...fieldProps("postanski_broj")} autoComplete="postal-code" inputMode="numeric" maxLength={5} />
                <FormField {...fieldProps("grad")} autoComplete="address-level2" required />
              </div>
            </div>
          </fieldset>

          {hasStickers ? (
            <fieldset className="form-step">
              <legend>
                <span className="step-n">3</span>Ugradnja stikera
              </legend>
              <div className="grid gap-4">
                <StickerInstallation
                  value={stickerInstallation}
                  onChange={setStickerInstallation}
                  showError={submitted}
                  fee={quote.stickerInstallationFee}
                  note="Jedan dolazak za sve stikere iz porudžbine."
                />
                {stickerInstallation ? <Toggle label="Ugradnja je na adresi za dostavu" checked={sameAddress} onChange={setSameAddress} /> : null}
                {separateAddress ? (
                  <fieldset className="choice-group">
                    <legend className="label">Adresa ugradnje</legend>
                    <div className="grid gap-1">
                      <FormField {...fieldProps("ugradnja_adresa")} autoComplete="section-ugradnja street-address" required />
                      <div className="grid gap-x-4 gap-y-1 sm:grid-cols-[12rem_1fr]">
                        <FormField {...fieldProps("ugradnja_postanski_broj")} autoComplete="section-ugradnja postal-code" inputMode="numeric" maxLength={5} />
                        <FormField {...fieldProps("ugradnja_grad")} autoComplete="section-ugradnja address-level2" required />
                      </div>
                    </div>
                  </fieldset>
                ) : null}
                <div role="status">{question ? <p className="notice notice-quiet">{question}</p> : null}</div>
              </div>
            </fieldset>
          ) : null}

          <fieldset className="form-step">
            <legend>
              <span className="step-n">{hasStickers ? 4 : 3}</span>Napomena
            </legend>
            <div>
              <FormField {...fieldProps("napomena")} as="textarea" rows={4} />
            </div>
          </fieldset>

          <Honeypot value={honeypot} onChange={setHoneypot} />

          <div className="grid gap-3.5 border-t border-ink pt-5">
            {changed ? (
              <div ref={changedRef} tabIndex={-1} role="alert" className="notice notice-error outline-none">
                <p className="font-semibold">Obračun je promenjen. Porudžbina još nije poslata.</p>
                <p className="mt-1">
                  {changed.before === changed.after ? `Zbir je i dalje ${formatRSD(changed.after)}, ali su stavke promenjene.` : `Ranije ${formatRSD(changed.before)}, sada ${formatRSD(changed.after)}.`} Proverite novi obračun i potvrdite ponovo.
                </p>
              </div>
            ) : null}
            {state.status === "error" ? (
              <p className="notice notice-error" role="alert">
                {state.message}
              </p>
            ) : null}
            {/* aria-disabled while sending: a disabled button would drop keyboard focus, and it is needed again if sending fails. */}
            <button type="submit" className="btn btn-primary w-full" disabled={quote.status !== "ready"} aria-disabled={state.status === "submitting" || undefined}>
              {state.status === "submitting" ? "Šaljemo porudžbinu…" : changed ? "Potvrdite novi obračun i pošaljite" : "Pošaljite porudžbinu"}
            </button>
            <p className="text-center text-[0.84375rem] text-ink-2">
              Plaćanje nije online. Slanjem porudžbine šaljete nam podatke potrebne za njenu obradu i dostavu; javljamo vam se da potvrdimo detalje.
            </p>
          </div>
        </form>

        <aside aria-labelledby="vasa-porudzbina" className="order-first lg:order-none">
          <div className="panel p-7 lg:sticky lg:top-6">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
              <h2 id="vasa-porudzbina" className="text-[1.625rem] leading-tight">
                Vaša porudžbina
              </h2>
              <Link href="/cart" className="btn btn-secondary min-h-10 gap-2 px-3.5 text-[0.875rem]">
                <EditIcon size={16} />
                Izmeni korpu
              </Link>
            </div>
            <OrderSummary quote={quote} items={items} />
          </div>
        </aside>
      </div>
    </>
  );
}
