"use client";

import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { SearchIcon } from "@/components/icons";
import { collectionHref } from "@/lib/design-link";
import { MIN_LOADER_MS, appendGroup, atLeast, nextOffset } from "@/lib/list-loading";
import { MAX_QUERY, PAGE_SIZE, cleanQuery, pickTheme } from "@/lib/search";
import CollectionChips from "./CollectionChips";
import DesignCard from "./DesignCard";

// The list of designs on category and collection pages. The server renders the
// first group (and every ?strana=N page, as plain links); the browser then adds
// groups of 24 as the visitor nears the end, until the last one, and answers the
// search field.

const NEAR_END = 900; // px below the viewport at which the next group is requested
const TYPING_PAUSE = 300;

// Coming back from a design restores the list and the scroll position; opening
// the page from a link starts at the top.
let wentBack = false;
if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => (wentBack = true));
  document.addEventListener("click", () => (wentBack = false), true);
}
const cameBack = () => {
  if (wentBack) return true;
  const [entry] = performance.getEntriesByType?.("navigation") || [];
  // A full page load by the back button; later navigations in the same document are not one.
  return entry?.type === "back_forward" && entry.name === window.location.href;
};
const storageKey = () => `planetatapeta-lista:${window.location.pathname}${window.location.search}`;

function readSaved() {
  try {
    return cameBack() ? JSON.parse(sessionStorage.getItem(storageKey()) || "null") : null;
  } catch {
    return null;
  }
}

const NONE = [];

/** Cards already shown are not rendered again when a group is added. */
const Card = memo(DesignCard);

const never = () => () => {};
/** False in the server HTML and while hydrating, true afterwards. */
const useInteractive = () => useSyncExternalStore(never, () => true, () => false);

const queryString = ({ q, tema, pod, strana }) => {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (tema) params.set("tema", tema);
  if (pod) params.set("pod", pod);
  if (strana > 1) params.set("strana", String(strana));
  const text = params.toString();
  return text ? `?${text}` : "";
};

/**
 * initial: { items, total, more, offset, q, tema, pod } as rendered by the server.
 * collections: [{ slug, label }] of the category; collection: the open one, or null.
 * themes: [{ slug, label, subs }] of the open collection.
 */
export default function DesignBrowser({ category, categoryLabel, collections, collection = null, themes = NONE, price, initial }) {
  const [list, setList] = useState(initial);
  const [status, setStatus] = useState("idle"); // idle | loading (next group) | searching (new list) | error
  const [text, setText] = useState(initial.q);
  // The chosen theme, also while its designs are still loading.
  const [filter, setFilter] = useState({ tema: initial.tema, pod: initial.pod });
  const filterRef = useRef(filter);
  const latest = useRef(list);
  const statusRef = useRef(status);
  const request = useRef(null);
  const typing = useRef(null);
  const failed = useRef(null); // the request to repeat after an error
  const endRef = useRef(null);

  const interactive = useInteractive();

  const base = collection ? collectionHref(category, collection) : `/${category}`;
  const labels = Object.fromEntries(collections.map((c) => [c.slug, c.label]));

  const show = useCallback((next) => {
    latest.current = next;
    setList(next);
  }, []);
  const mark = useCallback((next) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  /**
   * Reads one group. A newer request cancels this one and its loader time, so a late answer is never shown.
   * minimum: the result (or the error) appears no sooner than this many ms after the start.
   */
  const load = useCallback(
    async ({ q, tema, pod, offset }, busy, apply, minimum = 0) => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      const start = performance.now();
      mark(busy);
      try {
        const params = new URLSearchParams({ vrsta: category, od: String(offset) });
        if (collection) params.set("kolekcija", collection);
        if (pod || tema) params.set("pod", pod || tema);
        if (q) params.set("q", q);
        const response = await fetch(`/api/catalog?${params}`, { signal: controller.signal });
        if (!response.ok) throw new Error(String(response.status));
        const data = await response.json();
        await atLeast(minimum, start, controller.signal);
        apply(data);
        mark("idle");
      } catch {
        await atLeast(minimum, start, controller.signal).catch(() => {});
        if (controller.signal.aborted) return;
        failed.current = [{ q, tema, pod, offset }, busy, apply, minimum];
        mark("error");
      }
    },
    [category, collection, mark],
  );

  /** The next group, one at a time: while one is loading or has failed, nothing else is requested. */
  const loadMore = useCallback(() => {
    const now = latest.current;
    if (!now.more || statusRef.current !== "idle") return;
    load({ q: now.q, tema: now.tema, pod: now.pod, offset: nextOffset(now) }, "loading", (data) => show(appendGroup(now, data)), MIN_LOADER_MS);
  }, [load, show]);

  /** A new search or theme: the list starts over and the address follows. wanted: { q, tema, pod } */
  const search = useCallback(
    (wanted) => {
      clearTimeout(typing.current);
      setFilter({ tema: wanted.tema, pod: wanted.pod });
      filterRef.current = { tema: wanted.tema, pod: wanted.pod };
      window.history.replaceState(null, "", `${window.location.pathname}${queryString(wanted)}`);
      load({ ...wanted, offset: 0 }, "searching", (data) => show({ ...data, ...wanted, offset: 0 }));
    },
    [load, show],
  );

  const type = (event) => {
    const value = event.target.value;
    setText(value);
    clearTimeout(typing.current);
    typing.current = setTimeout(() => {
      const q = cleanQuery(value);
      if (q !== latest.current.q || statusRef.current === "searching" || statusRef.current === "error") search({ q, ...filterRef.current });
    }, TYPING_PAUSE);
  };

  // Restore the list after "back", or catch up when the address says something else than the server's list.
  useEffect(() => {
    const saved = readSaved();
    const params = new URLSearchParams(window.location.search);
    const q = cleanQuery(params.get("q"));
    const { tema, pod } = pickTheme(themes, { tema: params.get("tema"), pod: params.get("pod") });
    if (saved?.list?.items?.length) {
      // The saved list exists only in this browser, so it replaces the server's list after hydration.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      show(saved.list);
      setText(saved.list.q);
      filterRef.current = pickTheme(themes, saved.list);
      setFilter(filterRef.current);
      requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, saved.y)));
    } else if (q !== initial.q || tema !== initial.tema || pod !== initial.pod) {
      setText(q);
      search({ q, tema, pod });
    }
    return () => {
      clearTimeout(typing.current);
      request.current?.abort();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useCallback(() => {
    try {
      sessionStorage.setItem(storageKey(), JSON.stringify({ list: latest.current, y: window.scrollY }));
    } catch {
      // Storage full or blocked: "back" then shows the first group.
    }
  }, []);
  useEffect(() => {
    window.addEventListener("pagehide", save);
    return () => window.removeEventListener("pagehide", save);
  }, [save]);

  // A new observer after every change always reports the current position first, so a list
  // shorter than the screen goes on to the next group. None while loading, after an error or at the end.
  useEffect(() => {
    if (!list.more || status !== "idle") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.at(-1).isIntersecting) loadMore();
      },
      { rootMargin: `0px 0px ${NEAR_END}px 0px` },
    );
    observer.observe(endRef.current);
    return () => observer.disconnect();
  }, [list, status, loadMore]);

  const { items, total, more, q, offset } = list;
  const { tema, pod } = filter;
  const subs = themes.find((t) => t.slug === tema)?.subs || NONE;
  const shownTo = Math.min(total, nextOffset(list));
  const page = Math.floor(offset / PAGE_SIZE) + 1;
  const nextPage = Math.floor(nextOffset(list) / PAGE_SIZE) + 1;
  const announcement =
    status === "searching" ? "Pretraživanje…" : status === "loading" ? "Učitavanje…" : status === "error" ? "" : list.added ? `Učitano još: ${list.added}. Prikazano ${shownTo} od ${total}.` : q || tema ? `Pronađeno: ${total}.` : "";

  return (
    <>
      <div className="page grid grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-3 pt-7 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)]">
        <CollectionChips
          label="Kolekcije"
          chips={[
            { key: "sve", label: "Sve", href: `/${category}${queryString({ q })}`, current: !collection },
            ...collections.map((c) => ({ key: c.slug, label: c.label, href: `${collectionHref(category, c.slug)}${queryString({ q })}`, current: c.slug === collection })),
          ]}
        />
        <form
          role="search"
          action={base}
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            search({ q: cleanQuery(text), tema, pod });
          }}
        >
          <div className="relative">
            <label className="sr-only" htmlFor="pretraga-liste">
              Pretraga: {(collection ? labels[collection] : null) || categoryLabel}
            </label>
            <SearchIcon size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-2" />
            <input id="pretraga-liste" name="q" type="search" className="input filter-control !pl-11" value={text} onChange={type} maxLength={MAX_QUERY} autoComplete="off" placeholder="Pretražite motive, npr. cvet" />
          </div>
          {themes.length ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:max-w-[36rem]">
              <Dropdown id="tema" label="Tema" all="Sve teme" value={tema} options={themes} onChange={(value) => search({ q: cleanQuery(text), tema: value, pod: "" })} />
              {subs.length > 1 || pod ? (
                <Dropdown id="pod" label="Potkategorija" all="Sve potkategorije" value={pod} options={subs} onChange={(value) => search({ q: cleanQuery(text), tema, pod: value })} />
              ) : null}
            </div>
          ) : null}
        </form>
      </div>

      <p role="status" className="sr-only">
        {announcement}
      </p>
      <section aria-label="Dizajni" aria-busy={status === "searching" || status === "loading"} className="page pt-6">
        <p className="min-h-6 text-[0.875rem] text-ink-2">
          {status === "searching" ? "Pretraživanje…" : total === 0 ? "" : `Prikazano ${offset ? `${offset + 1}–${shownTo}` : shownTo} od ${total}`}
        </p>
        {offset > 0 ? (
          <p className="mt-2">
            <a className="link" href={`${base}${queryString({ q, tema, pod, strana: page - 1 })}`}>
              Prethodna strana
            </a>
          </p>
        ) : null}

        {items.length ? (
          <ul
            className={`mt-4 grid grid-cols-2 gap-x-3.5 gap-y-7 transition-opacity lg:grid-cols-4 lg:gap-x-6 lg:gap-y-10 ${status === "searching" ? "opacity-50" : ""}`}
            onClickCapture={save}
          >
            {items.map((design, index) => (
              <li key={design.id}>
                <Card design={design} meta={collection ? null : labels[design.collection]} price={price} priority={index < 4 && offset === 0} headingLevel="h2" />
              </li>
            ))}
          </ul>
        ) : status === "idle" ? (
          <div className="mt-4 border-t border-ink pt-8">
            <p className="text-[1.0625rem]">{q ? `Nema dizajna za „${q}”.` : "Ovde trenutno nema dizajna."}</p>
            {q || tema ? (
              <button
                type="button"
                className="btn btn-secondary mt-5"
                onClick={() => {
                  setText("");
                  search({ q: "", tema: "", pod: "" });
                }}
              >
                Prikaži sve
              </button>
            ) : null}
          </div>
        ) : null}

        <div ref={endRef} className="mt-10 flex min-h-14 flex-wrap items-center justify-center gap-4 text-center">
          {status === "error" ? (
            <>
              <p role="alert" className="notice notice-error">
                Dizajni nisu učitani. Proverite vezu.
              </p>
              <button type="button" className="btn btn-secondary" onClick={() => failed.current && load(...failed.current)}>
                Pokušaj ponovo
              </button>
            </>
          ) : status === "loading" ? (
            <p className="flex items-center gap-2.5 text-[0.875rem] text-ink-2" data-loader aria-hidden="true">
              <span className="loader" />
              Učitavanje…
            </p>
          ) : items.length && !more && status === "idle" ? (
            <p className="text-[0.875rem] text-ink-2">Prikazani su svi motivi{q ? ` za „${q}”` : ""}.</p>
          ) : null}
          {/* For search engines and visitors without JavaScript; the interactive list loads by itself. */}
          {more ? (
            <a className="link" hidden={interactive} href={`${base}${queryString({ q, tema, pod, strana: nextPage })}`}>
              Sledeća strana
            </a>
          ) : null}
        </div>
      </section>
    </>
  );
}

function Dropdown({ id, label, all, value, options, onChange }) {
  return (
    <label className="field" htmlFor={`lista-${id}`}>
      <span className="label">{label}</span>
      <select id={`lista-${id}`} name={value ? id : undefined} className="input filter-control" value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{all}</option>
        {options.map((o) => (
          <option key={o.slug} value={o.slug}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
