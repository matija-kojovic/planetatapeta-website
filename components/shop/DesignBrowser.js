"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { collectionHref } from "@/lib/design-link";
import { MAX_QUERY, PAGE_SIZE, cleanQuery } from "@/lib/search";
import CollectionChips from "./CollectionChips";
import DesignCard from "./DesignCard";

// The list of designs on category and collection pages. The server renders the
// first group (and every ?strana=N page, as plain links); the browser then adds
// groups of 24 as the visitor nears the end, and answers the search field.

const AUTO_GROUPS = 4; // groups added by scrolling; then the visitor asks for more, so the footer can be reached
const NEAR_END = 900; // px left below the viewport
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
  const automatic = useRef(0);
  const endRef = useRef(null);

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

  /** Reads one group. A newer request cancels this one, so a late answer is never shown. */
  const load = useCallback(
    async ({ q, pod, offset }, busy, apply) => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      mark(busy);
      try {
        const params = new URLSearchParams({ vrsta: category, od: String(offset) });
        if (collection) params.set("kolekcija", collection);
        if (pod) params.set("pod", pod);
        if (q) params.set("q", q);
        const response = await fetch(`/api/catalog?${params}`, { signal: controller.signal });
        if (!response.ok) throw new Error(String(response.status));
        const data = await response.json();
        if (request.current !== controller) return;
        apply(data);
        mark("idle");
      } catch {
        if (controller.signal.aborted || request.current !== controller) return;
        failed.current = [{ q, pod, offset }, busy, apply];
        mark("error");
      }
    },
    [category, collection, mark],
  );

  const loadMore = useCallback(() => {
    const now = latest.current;
    if (!now.more || statusRef.current !== "idle") return;
    // Positions are counted on the server, so designs dropped here as repeats still move the offset.
    const offset = now.next ?? now.offset + now.items.length;
    load({ q: now.q, pod: now.pod, offset }, "loading", (data) => {
      const seen = new Set(now.items.map((d) => d.id));
      show({ ...now, items: [...now.items, ...data.items.filter((d) => !seen.has(d.id))], total: data.total, more: data.more, next: offset + PAGE_SIZE });
    });
  }, [load, show]);

  /** A new search or subcategory: the list starts over and the address follows. */
  const search = useCallback(
    (q, pod) => {
      clearTimeout(typing.current);
      window.history.replaceState(null, "", `${window.location.pathname}${queryString({ q, pod })}`);
      load({ q, pod, offset: 0 }, "searching", (data) => {
        automatic.current = 0;
        show({ ...data, offset: 0, q, pod });
      });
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
      automatic.current = saved.automatic || 0;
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
      sessionStorage.setItem(storageKey(), JSON.stringify({ list: latest.current, automatic: automatic.current, y: window.scrollY }));
    } catch {
      // Storage full or blocked: "back" then shows the first group.
    }
  }, []);
  useEffect(() => {
    window.addEventListener("pagehide", save);
    return () => window.removeEventListener("pagehide", save);
  }, [save]);

  // Checked on scroll, on resize and after every added group: a group shorter than the screen leads to the next one.
  useEffect(() => {
    const check = () => {
      const end = endRef.current?.getBoundingClientRect();
      if (!end || automatic.current >= AUTO_GROUPS || !latest.current.more || statusRef.current !== "idle") return;
      if (end.top - window.innerHeight > NEAR_END) return;
      automatic.current += 1;
      loadMore();
    };
    check();
    window.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    return () => {
      window.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
    };
  }, [list, status, loadMore]);

  const { items, total, more, q, pod, offset } = list;
  const shownTo = Math.min(total, list.next ?? offset + items.length);
  const page = Math.floor(offset / PAGE_SIZE) + 1;
  const nextPage = Math.floor((list.next ?? offset + PAGE_SIZE) / PAGE_SIZE) + 1;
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

      <section aria-label="Dizajni" aria-busy={status === "searching" || status === "loading"} className="page pt-6">
        <p role="status" className="min-h-6 text-[0.875rem] text-ink-2">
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
                <DesignCard design={design} meta={collection ? null : labels[design.collection]} price={price} priority={index < 4 && offset === 0} headingLevel="h2" />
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

        <div ref={endRef} className="mt-10 flex min-h-12 flex-wrap items-center justify-center gap-4 text-center">
          {status === "error" ? (
            <>
              <p role="alert" className="notice notice-error">
                Dizajni nisu učitani. Proverite vezu.
              </p>
              <button type="button" className="btn btn-secondary" onClick={() => failed.current && load(...failed.current)}>
                Pokušaj ponovo
              </button>
            </>
          ) : more && status !== "searching" ? (
            // A real link, so the next designs can be reached without JavaScript and by search engines.
            <a
              className="btn btn-secondary"
              href={`${base}${queryString({ q, pod, strana: nextPage })}`}
              aria-disabled={status === "loading" || undefined}
              onClick={(event) => {
                if (plain(event)) return;
                event.preventDefault();
                loadMore();
              }}
            >
              {status === "loading" ? "Učitavanje…" : "Učitaj još"}
            </a>
          ) : items.length && status === "idle" ? (
            <p className="text-[0.875rem] text-ink-2">To su svi dizajni{q ? ` za „${q}”` : ""}.</p>
          ) : null}
        </div>
      </section>
    </>
  );
}
