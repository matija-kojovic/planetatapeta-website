"use client";

import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { collectionHref } from "@/lib/design-link";
import { MIN_LOADER_MS, appendGroup, atLeast, nextOffset } from "@/lib/list-loading";
import { MAX_QUERY, PAGE_SIZE, cleanQuery } from "@/lib/search";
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

/** Cards already shown are not rendered again when a group is added. */
const Card = memo(DesignCard);

const never = () => () => {};
/** False in the server HTML and while hydrating, true afterwards. */
const useInteractive = () => useSyncExternalStore(never, () => true, () => false);

const queryString = ({ q, pod, strana }) => {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (pod) params.set("pod", pod);
  if (strana > 1) params.set("strana", String(strana));
  const text = params.toString();
  return text ? `?${text}` : "";
};

/**
 * initial: { items, total, more, offset, q, pod } as rendered by the server.
 * collections: [{ slug, label }] of the category; collection: the open one, or null.
 */
export default function DesignBrowser({ category, categoryLabel, collections, collection = null, subcollections = [], price, initial }) {
  const [list, setList] = useState(initial);
  const [status, setStatus] = useState("idle"); // idle | loading (next group) | searching (new list) | error
  const [text, setText] = useState(initial.q);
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
    async ({ q, pod, offset }, busy, apply, minimum = 0) => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      const start = performance.now();
      mark(busy);
      try {
        const params = new URLSearchParams({ vrsta: category, od: String(offset) });
        if (collection) params.set("kolekcija", collection);
        if (pod) params.set("pod", pod);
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
        failed.current = [{ q, pod, offset }, busy, apply, minimum];
        mark("error");
      }
    },
    [category, collection, mark],
  );

  /** The next group, one at a time: while one is loading or has failed, nothing else is requested. */
  const loadMore = useCallback(() => {
    const now = latest.current;
    if (!now.more || statusRef.current !== "idle") return;
    load({ q: now.q, pod: now.pod, offset: nextOffset(now) }, "loading", (data) => show(appendGroup(now, data)), MIN_LOADER_MS);
  }, [load, show]);

  /** A new search or subcategory: the list starts over and the address follows. */
  const search = useCallback(
    (q, pod) => {
      clearTimeout(typing.current);
      window.history.replaceState(null, "", `${window.location.pathname}${queryString({ q, pod })}`);
      load({ q, pod, offset: 0 }, "searching", (data) => show({ ...data, offset: 0, q, pod }));
    },
    [load, show],
  );

  const type = (event) => {
    const value = event.target.value;
    setText(value);
    clearTimeout(typing.current);
    typing.current = setTimeout(() => {
      const q = cleanQuery(value);
      if (q !== latest.current.q || statusRef.current === "searching" || statusRef.current === "error") search(q, latest.current.pod);
    }, TYPING_PAUSE);
  };

  // Restore the list after "back", or catch up when the address says something else than the server's list.
  useEffect(() => {
    const saved = readSaved();
    const params = new URLSearchParams(window.location.search);
    const q = cleanQuery(params.get("q"));
    const pod = params.get("pod") || "";
    if (saved?.list?.items?.length) {
      // The saved list exists only in this browser, so it replaces the server's list after hydration.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      show(saved.list);
      setText(saved.list.q);
      requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, saved.y)));
    } else if (q !== initial.q || pod !== initial.pod) {
      setText(q);
      search(q, pod);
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

  const { items, total, more, q, pod, offset } = list;
  const shownTo = Math.min(total, nextOffset(list));
  const page = Math.floor(offset / PAGE_SIZE) + 1;
  const nextPage = Math.floor(nextOffset(list) / PAGE_SIZE) + 1;
  const announcement =
    status === "searching" ? "Pretraživanje…" : status === "loading" ? "Učitavanje…" : status === "error" ? "" : list.added ? `Učitano još: ${list.added}. Prikazano ${shownTo} od ${total}.` : q || pod ? `Pronađeno: ${total}.` : "";
  const plain = (event) => event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;

  const pickSubcollection = (event, chip) => {
    if (plain(event)) return;
    event.preventDefault();
    search(cleanQuery(text), chip.value);
  };

  return (
    <>
      <CollectionChips
        label="Kolekcije"
        className="page pt-7"
        chips={[
          { key: "sve", label: "Sve", href: `/${category}${queryString({ q })}`, current: !collection },
          ...collections.map((c) => ({ key: c.slug, label: c.label, href: `${collectionHref(category, c.slug)}${queryString({ q })}`, current: c.slug === collection })),
        ]}
      />
      {subcollections.length > 1 ? (
        <CollectionChips
          label="Potkategorije"
          className="page pt-3"
          currentValue="true"
          chips={[{ slug: "", label: "Sve potkategorije" }, ...subcollections].map((s) => ({
            key: s.slug || "sve",
            label: s.label,
            href: `${base}${queryString({ q, pod: s.slug })}`,
            value: s.slug,
            current: s.slug === pod,
          }))}
          onPick={pickSubcollection}
        />
      ) : null}

      <form
        role="search"
        action={base}
        className="page pt-5"
        onSubmit={(event) => {
          event.preventDefault();
          search(cleanQuery(text), pod);
        }}
      >
        <label className="field max-w-[26rem]" htmlFor="pretraga-liste">
          <span className="label">Pretraga: {(collection ? labels[collection] : null) || categoryLabel}</span>
          <input id="pretraga-liste" name="q" type="search" className="input" value={text} onChange={type} maxLength={MAX_QUERY} autoComplete="off" placeholder="npr. konj, cvet, more" />
        </label>
        {pod ? <input type="hidden" name="pod" value={pod} /> : null}
      </form>

      <p role="status" className="sr-only">
        {announcement}
      </p>
      <section aria-label="Dizajni" aria-busy={status === "searching" || status === "loading"} className="page pt-6">
        <p className="min-h-6 text-[0.875rem] text-ink-2">
          {status === "searching" ? "Pretraživanje…" : total === 0 ? "" : `Prikazano ${offset ? `${offset + 1}–${shownTo}` : shownTo} od ${total}`}
        </p>
        {offset > 0 ? (
          <p className="mt-2">
            <a className="link" href={`${base}${queryString({ q, pod, strana: page - 1 })}`}>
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
            {q || pod ? (
              <button
                type="button"
                className="btn btn-secondary mt-5"
                onClick={() => {
                  setText("");
                  search("", "");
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
            <a className="link" hidden={interactive} href={`${base}${queryString({ q, pod, strana: nextPage })}`}>
              Sledeća strana
            </a>
          ) : null}
        </div>
      </section>
    </>
  );
}
