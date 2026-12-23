"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useCart } from "@/components/CartProvider";
import { ArrowIcon, BagIcon, CloseIcon, MenuIcon, SearchIcon } from "@/components/icons";
import { designHref, isPrepared } from "@/lib/design-link";
import { cleanQuery, fold, searchWords } from "@/lib/search";
import { phoneDigits } from "@/lib/site";

const isCurrent = (pathname, href) => pathname === href || pathname.startsWith(`${href}/`);
const OPEN_SEARCH = "planetatapeta:search";

/** Centred uppercase category row under the masthead (desktop). Hover is a light underline, the current page a green one; never bolder, so nothing shifts. */
export function DesktopNav({ items }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Glavna navigacija" className="hidden border-y border-line lg:block">
      <ul className="page flex flex-wrap justify-center gap-x-[2.125rem]">
        {items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={isCurrent(pathname, item.href) ? "page" : undefined}
              className="-mb-px flex min-h-[3.125rem] items-center border-b-2 border-transparent text-[0.8125rem] font-medium uppercase tracking-[0.12em] no-underline transition-colors hover:border-sage hover:text-teal aria-[current=page]:border-teal aria-[current=page]:text-teal"
            >
              {item.navLabel}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Cart link with its count. The badge's slot is always there, so the count appearing does not move the header. */
export function CartLink() {
  const { count, ready } = useCart();
  const current = usePathname() === "/cart";
  const shown = ready && count > 0;
  const label = shown ? `Korpa, ${count} ${count === 1 ? "proizvod" : "proizvoda"}` : "Korpa";
  return (
    <Link
      href="/cart"
      aria-current={current ? "page" : undefined}
      className="flex min-h-11 min-w-11 items-center justify-end gap-2 text-[0.875rem] no-underline hover:text-teal"
      aria-label={label}
    >
      <BagIcon size={20} />
      <span className={`hidden lg:inline ${current ? "underline decoration-teal decoration-2 underline-offset-[6px]" : ""}`}>Korpa</span>
      <span
        className={`tabular grid h-5 min-w-5 place-items-center rounded-full bg-teal px-1.5 text-[0.71875rem] font-semibold leading-none text-field ${shown ? "" : "invisible"}`}
        aria-hidden="true"
      >
        {shown ? (count > 99 ? "99+" : count) : 0}
      </span>
    </Link>
  );
}

/** Phone menu: a sheet with the categories in the display face, search and the phone number. */
export function MobileMenu({ items, phone }) {
  const dialogRef = useRef(null);
  const pathname = usePathname();

  // Close when navigation happens (including browser back/forward).
  useEffect(() => {
    dialogRef.current?.close();
  }, [pathname]);

  const open = () => dialogRef.current?.showModal();
  const close = () => dialogRef.current?.close();
  const search = () => {
    close();
    window.dispatchEvent(new Event(OPEN_SEARCH));
  };

  return (
    <div className="lg:hidden">
      <button type="button" className="-ml-3 grid min-h-11 min-w-11 place-items-center" onClick={open} aria-haspopup="dialog" aria-controls="mobile-menu" aria-label="Meni">
        <MenuIcon size={22} />
      </button>

      <dialog
        id="mobile-menu"
        ref={dialogRef}
        aria-label="Meni"
        className="sheet m-0 mr-auto h-dvh max-h-dvh w-full max-w-[26rem] bg-field p-0"
        onClick={(event) => event.target === dialogRef.current && close()}
      >
        <div className="flex min-h-full flex-col">
          <div className="flex min-h-[4.125rem] items-center justify-between border-b border-line px-5">
            <span className="font-display text-[1.3rem] font-medium tracking-[0.12em]">PLANETATAPETA</span>
            <button type="button" className="-mr-3 grid min-h-11 min-w-11 place-items-center" onClick={close} aria-label="Zatvori meni">
              <CloseIcon size={22} />
            </button>
          </div>

          <button type="button" onClick={search} className="flex min-h-[3.625rem] cursor-pointer items-center gap-3 border-b border-line px-5 text-left text-ink-2">
            <SearchIcon size={18} />
            Pretraga
          </button>

          <nav aria-label="Glavna navigacija">
            <ul>
              {items.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={close}
                    aria-current={isCurrent(pathname, item.href) ? "page" : undefined}
                    className="flex min-h-[3.625rem] items-center justify-between gap-4 border-b border-line px-5 font-display text-[1.5rem] no-underline aria-[current=page]:text-teal"
                  >
                    {item.label}
                    <ArrowIcon size={20} />
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <p className="px-5 pb-6 pt-5 text-[0.875rem] text-ink-2">
            <a href={`tel:+${phoneDigits(phone)}`} className="text-ink">
              {phone}
            </a>
          </p>
        </div>
      </dialog>
    </div>
  );
}

/**
 * "Pretraga": categories, collections and designs, without leaving the page.
 * index holds the categories and collections; designs are asked for on the server.
 */
export function SearchDialog({ index }) {
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState({ q: "", items: [], total: 0 }); // failed: true when the server did not answer
  const [attempt, setAttempt] = useState(0);
  const pathname = usePathname();

  const q = cleanQuery(query);
  const words = searchWords(q);
  const active = words.length > 0;
  const waiting = active && found.q !== q;

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/catalog?q=${encodeURIComponent(q)}`, { signal: controller.signal });
        if (!response.ok) throw new Error(String(response.status));
        const { items, total } = await response.json();
        setFound({ q, items, total });
      } catch {
        if (!controller.signal.aborted) setFound({ q, items: [], total: 0, failed: true });
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q, active, attempt]);

  const labels = Object.fromEntries(index.filter((e) => e.key).map((e) => [e.key, e.name]));
  const places = active ? index.filter((e) => words.every((w) => fold(`${e.name} ${e.context}`).includes(w))) : index.filter((e) => e.context === "Kategorija");
  const designs = waiting || !active ? [] : found.items;
  const results = [
    ...places,
    ...designs.map((d) => ({ name: d.name, href: designHref(d), context: labels[`${d.category}/${d.collection}`] || "", src: d.thumb || d.src })),
  ];
  const total = places.length + (active && !waiting ? found.total : 0);
  const more = !waiting && active && found.total > found.items.length;

  const open = () => {
    dialogRef.current?.showModal();
    requestAnimationFrame(() => inputRef.current?.focus());
  };
  const close = () => dialogRef.current?.close();

  useEffect(() => {
    window.addEventListener(OPEN_SEARCH, open);
    return () => window.removeEventListener(OPEN_SEARCH, open);
  }, []);
  useEffect(() => {
    close();
  }, [pathname]);

  return (
    <>
      {/* The padding enlarges the clickable area; the negative margin keeps the icon on the page edge. */}
      <button type="button" onClick={open} className="-ml-5 hidden min-h-14 cursor-pointer items-center gap-2 px-5 text-[0.875rem] hover:text-teal lg:flex" aria-haspopup="dialog">
        <SearchIcon size={18} />
        Pretraga
      </button>

      <dialog
        ref={dialogRef}
        aria-label="Pretraga"
        className="m-0 mx-auto mt-0 max-h-dvh w-full max-w-none bg-paper p-0 lg:mt-16 lg:max-h-[80dvh] lg:max-w-[46rem] lg:border lg:border-line"
        onClick={(event) => event.target === dialogRef.current && close()}
      >
        <div className="flex max-h-[inherit] flex-col">
          <div className="flex items-center gap-3 border-b border-line px-5 py-3 has-[input:focus-visible]:border-teal has-[input:focus-visible]:shadow-[inset_0_-1px_0_var(--color-teal)]">
            <SearchIcon size={20} className="shrink-0 text-ink-2" />
            <label htmlFor="site-search" className="sr-only">
              Pretražite dizajne i proizvode
            </label>
            <input
              ref={inputRef}
              id="site-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Pretražite dizajne i proizvode"
              autoComplete="off"
              className="min-h-12 min-w-0 flex-1 bg-transparent text-[1.0625rem] outline-none placeholder:text-ink-2"
            />
            <button type="button" onClick={close} className="-mr-3 grid min-h-11 min-w-11 place-items-center" aria-label="Zatvori pretragu">
              <CloseIcon size={22} />
            </button>
          </div>

          <p role="status" className="t-label px-5 pb-2 pt-4">
            {!active ? "Kategorije" : waiting ? "Pretraživanje…" : found.failed ? "Dizajni trenutno ne mogu da se pretraže" : total ? `Rezultati: ${total}` : "Nema rezultata"}
          </p>
          <ul className="overflow-y-auto px-5 pb-5">
            {results.map((r) => (
              <li key={r.href} className="border-b border-line">
                <Link href={r.href} onClick={close} className="flex min-h-[3.5rem] items-center gap-4 py-2 no-underline hover:text-teal">
                  {r.src ? (
                    <span className="board w-12 shrink-0 !p-1">
                      <Image src={r.src} alt="" width={96} height={96} sizes="48px" unoptimized={isPrepared(r.src)} />
                    </span>
                  ) : null}
                  <span className="min-w-0">
                    <span className="block font-medium leading-snug">{r.name}</span>
                    <span className="block text-[0.8125rem] text-ink-2">{r.context}</span>
                  </span>
                </Link>
              </li>
            ))}
            {active && !waiting && found.failed ? (
              <li className="py-4">
                <button type="button" className="btn btn-secondary" onClick={() => {
                  setFound({ q: "", items: [], total: 0 });
                  setAttempt((n) => n + 1);
                }}>
                  Pokušaj ponovo
                </button>
              </li>
            ) : null}
            {more
              ? [
                  ["zidni-stikeri", "Svi zidni stikeri"],
                  ["tapete", "Sve tapete"],
                ].map(([slug, label]) => (
                  <li key={slug} className="border-b border-line">
                    <Link href={`/${slug}?q=${encodeURIComponent(q)}`} prefetch={false} onClick={close} className="link flex min-h-[3.25rem] items-center">
                      {label} za „{q}”
                    </Link>
                  </li>
                ))
              : null}
          </ul>
        </div>
      </dialog>
    </>
  );
}
