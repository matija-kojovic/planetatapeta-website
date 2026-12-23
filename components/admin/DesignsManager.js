"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import DesignEditor from "./DesignEditor";
import { DesignThumb, hasWarnings, warningSummary } from "./DesignWarnings";
import NewDesign from "./NewDesign";
import { send } from "./send";
import { splitTheme, subsOf, themeLabels, themesOf } from "./themes";

// Admin: the list of designs. Filters and the page number are in the address and
// the server answers with 24 designs and exact counts. A selection is a set of
// designs with their versions: bulk actions apply to that set and nothing else.

const STATUSES = [
  ["all", "Svi osim arhive"],
  ["active", "Aktivni"],
  ["inactive", "Neaktivni"],
  ["archived", "Arhiva"],
];
const WARNINGS = [
  ["all", "Sa i bez upozorenja"],
  ["none", "Bez upozorenja"],
  ["any", "Sa bilo kojim upozorenjem"],
  ["rights", "Prava"],
  ["content", "Sadržaj"],
  ["quality", "Kvalitet slike"],
  ["description", "Opis"],
  ["duplicate", "Mogući duplikati"],
  ["image", "Slika nije spremna"],
];

const filterParams = (f) => {
  const params = new URLSearchParams();
  if (f.q) params.set("q", f.q);
  if (f.category) params.set("vrsta", f.category);
  if (f.collection) params.set("kategorija", f.collection);
  if (f.subcollection) params.set("potkategorija", f.subcollection);
  if (f.status !== "all") params.set("status", f.status);
  if (f.warnings !== "all") params.set("upozorenja", f.warnings);
  return params;
};
const pageHref = (f, page) => {
  const params = filterParams(f);
  if (page > 1) params.set("strana", String(page));
  const text = params.toString();
  return `/admin/designs${text ? `?${text}` : ""}`;
};

const selectionOf = (designs) => designs.map((d) => [d.id, { v: d.version, warned: hasWarnings(d) }]);

/** 1 motiv, 2 motiva, 5 motiva, 21 motiv */
const motifs = (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? "motiv" : "motiva"}`;

export default function DesignsManager({ categories, filter, result, pageSize }) {
  const router = useRouter();
  const [loading, startLoading] = useTransition();
  const [query, setQuery] = useState(filter.q);
  const typing = useRef(null);
  const [selected, setSelected] = useState(new Map()); // id → { v, warned }
  const [message, setMessage] = useState(null); // { type, text, details? }
  const [busy, setBusy] = useState(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [confirm, setConfirm] = useState(null); // { title, text, action, run, danger }

  const { items, filtered } = result;
  const pages = Math.max(1, Math.ceil(filtered / pageSize));
  const category = categories.find((c) => c.slug === filter.category);
  const collection = category?.collections.find((c) => c.slug === filter.collection);
  const { theme, sub } = splitTheme(collection, filter.subcollection);
  const subs = subsOf(collection, theme);
  const allOnPage = items.length > 0 && items.every((d) => selected.has(d.id));
  const refresh = () => startLoading(() => router.refresh());

  useEffect(() => () => clearTimeout(typing.current), []);

  /** Another filter starts from page one, with nothing selected. */
  const apply = (patch) => {
    clearTimeout(typing.current);
    setSelected(new Map());
    setMessage(null);
    startLoading(() => router.replace(pageHref({ ...filter, q: query.trim(), ...patch }, 1), { scroll: false }));
  };

  const type = (event) => {
    const value = event.target.value;
    setQuery(value);
    clearTimeout(typing.current);
    typing.current = setTimeout(() => apply({ q: value.trim() }), 300);
  };

  const toggle = (design) =>
    setSelected((now) => {
      const next = new Map(now);
      if (!next.delete(design.id)) next.set(...selectionOf([design])[0]);
      return next;
    });

  const togglePage = () =>
    setSelected((now) => {
      const next = new Map(now);
      if (allOnPage) items.forEach((d) => next.delete(d.id));
      else selectionOf(items).forEach(([id, value]) => next.set(id, value));
      return next;
    });

  const selectFiltered = async () => {
    setBusy("select");
    const answer = await send("GET", `/api/admin/designs?${filterParams(filter)}`);
    setBusy(null);
    if (!answer.ok) return setMessage({ type: "error", text: answer.error });
    setSelected(new Map(answer.data.items.map((i) => [i.id, { v: i.v, warned: i.warned }])));
    setMessage(null);
  };

  const setActive = async (entries, active) => {
    setBusy("active");
    setMessage(null);
    const answer = await send("POST", "/api/admin/designs/active", { active, items: entries.map(([id, { v }]) => ({ id, v })) });
    setBusy(null);
    if (!answer.ok) {
      setMessage({ type: "error", text: answer.error });
      refresh();
      return;
    }
    const { done, failed } = answer.data;
    // What was not changed stays selected, so it can be looked at.
    setSelected((now) => new Map([...now].filter(([id]) => !done.some((d) => d.id === id))));
    const text = `${active ? "Aktivirano" : "Deaktivirano"}: ${motifs(done.length)}.`;
    setMessage(failed.length ? { type: "error", text: `${text} Nije promenjeno: ${failed.length}.`, details: failed.map((f) => `${f.name}: ${f.reason}`) } : { type: "ok", text });
    refresh();
  };

  const askBulk = (active) => {
    const entries = [...selected];
    const warned = entries.filter(([, value]) => value.warned).length;
    setConfirm({
      title: `${active ? "Aktivirati" : "Deaktivirati"} ${motifs(entries.length)}?`,
      text: active
        ? `${warned ? `Upozorenja ima ${warned} od ${entries.length}. ` : ""}Aktivirani motivi se odmah vide na sajtu. Aktivacija nije potvrda prava ni kvaliteta za štampu.`
        : "Motivi nestaju sa sajta i ne mogu da se poruče. Ostaju u adminu sa svim podacima.",
      action: active ? "Aktiviraj" : "Deaktiviraj",
      run: () => setActive(entries, active),
    });
  };

  /** One change of one design. */
  const change = async (design, request, okText) => {
    setBusy(design.id);
    setMessage(null);
    const answer = await request();
    setBusy(null);
    setMessage(answer.ok ? (okText ? { type: "ok", text: okText } : null) : { type: "error", text: answer.error });
    if (answer.ok) setSelected((now) => new Map([...now].filter(([id]) => id !== design.id)));
    refresh();
  };

  const archive = (design, archived) =>
    change(design, () => send("PATCH", "/api/admin/designs", { id: design.id, version: design.version, archived }), archived ? `„${design.name}” je u arhivi i ne vidi se na sajtu.` : `„${design.name}” je vraćen iz arhive kao neaktivan.`);

  const move = (design, delta) => change(design, () => send("PATCH", "/api/admin/designs", { id: design.id, move: delta }), `„${design.name}” je pomeren.`);

  const askDelete = (design) =>
    setConfirm({
      title: `Trajno obrisati „${design.name}”?`,
      text: "Motiv i njegova slika na sajtu se brišu i ne mogu da se vrate. Ako postoji u porudžbini, neće biti obrisan. Ako niste sigurni, izaberite arhivu.",
      action: "Trajno obriši",
      danger: true,
      run: () => change(design, () => send("DELETE", `/api/admin/designs?id=${encodeURIComponent(design.id)}`), `„${design.name}” je obrisan.`),
    });

  const saved = (design) => {
    setSelected((now) => (now.has(design.id) ? new Map(now).set(design.id, { v: design.version, warned: hasWarnings(design) }) : now));
    refresh();
  };

  return (
    <div className="mt-6">
      <p className="tabular text-[0.9375rem]">
        Ukupno {result.total}: <b>{result.active}</b> aktivnih, <b>{result.inactive}</b> neaktivnih. U arhivi {result.archived}.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" onClick={() => setAdding((v) => !v)} aria-expanded={adding}>
          Novi motiv
        </button>
        <Link href="/admin/designs/kategorije" className="btn btn-secondary">
          Kolekcije, teme i potkategorije
        </Link>
      </div>
      {adding ? <NewDesign categories={categories} initial={filter} onAdded={refresh} onClose={() => setAdding(false)} /> : null}

      <form
        role="search"
        className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
        onSubmit={(event) => {
          event.preventDefault();
          apply({});
        }}
      >
        <label className="field" htmlFor="dizajni-q">
          <span className="label">Pretraga</span>
          <input id="dizajni-q" type="search" className="input" value={query} onChange={type} maxLength={80} placeholder="naziv, tag ili oznaka (stk-0001)" autoComplete="off" />
        </label>
        <Filter id="vrsta" label="Vrsta" value={filter.category} onChange={(v) => apply({ category: v, collection: "", subcollection: "" })} options={[["", "Sve vrste"], ...categories.map((c) => [c.slug, c.label])]} />
        <Filter id="kategorija" label="Glavna kolekcija" value={filter.collection} disabled={!category} onChange={(v) => apply({ collection: v, subcollection: "" })} options={[["", category ? "Sve kolekcije" : "Prvo izaberite vrstu"], ...(category?.collections || []).map((c) => [c.slug, c.label])]} />
        <Filter id="tema" label="Tema" value={theme} disabled={!themesOf(collection).length} onChange={(v) => apply({ subcollection: v })} options={[["", collection ? "Sve teme" : "Prvo izaberite kolekciju"], ...themesOf(collection).map((s) => [s.slug, s.label])]} />
        <Filter id="potkategorija" label="Potkategorija" value={sub} disabled={!subs.length} onChange={(v) => apply({ subcollection: v || theme })} options={[["", theme || !collection ? "Sve potkategorije" : "Prvo izaberite temu"], ...subs.map((s) => [s.slug, s.label])]} />
        <Filter id="status" label="Aktivnost" value={filter.status} onChange={(v) => apply({ status: v })} options={STATUSES} />
        <Filter id="upozorenja" label="Upozorenja" value={filter.warnings} onChange={(v) => apply({ warnings: v })} options={WARNINGS} />
      </form>

      <div role="status" aria-live="polite" className="mt-4 min-h-6">
        {message ? (
          <div className={`notice ${message.type === "ok" ? "notice-ok" : "notice-error"}`}>
            <p>{message.text}</p>
            {message.details ? (
              <ul className="mt-2 max-h-48 list-disc overflow-y-auto pl-5 text-[0.875rem]">
                {message.details.map((text, i) => (
                  <li key={i}>{text}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="sticky top-0 z-10 -mx-1 mt-2 flex flex-wrap items-center gap-2 border-b border-line bg-paper px-1 py-3">
        <button type="button" className="btn btn-quiet" onClick={togglePage} disabled={!items.length || Boolean(busy)}>
          {allOnPage ? "Poništi izbor na ovoj stranici" : `Označi ovu stranicu (${items.length})`}
        </button>
        {filtered > items.length ? (
          <button type="button" className="btn btn-quiet" onClick={selectFiltered} disabled={Boolean(busy) || loading}>
            {busy === "select" ? "Označavanje…" : `Označi sve filtrirane (${filtered})`}
          </button>
        ) : null}
        {selected.size ? (
          <>
            <span className="text-[0.9375rem] font-semibold">Označeno: {selected.size}</span>
            <button type="button" className="btn btn-primary" onClick={() => askBulk(true)} disabled={Boolean(busy)}>
              Aktiviraj
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => askBulk(false)} disabled={Boolean(busy)}>
              Deaktiviraj
            </button>
            <button type="button" className="btn btn-quiet" onClick={() => setSelected(new Map())} disabled={Boolean(busy)}>
              Poništi izbor
            </button>
          </>
        ) : null}
        <span className="ml-auto text-[0.875rem] text-ink-2">
          {loading ? "Učitavanje… " : ""}
          {filtered ? `${(filter.page - 1) * pageSize + 1}–${(filter.page - 1) * pageSize + items.length} od ${filtered}` : ""}
        </span>
      </div>

      {items.length ? (
        <ul className={`mt-4 grid gap-3 xl:grid-cols-2 ${loading ? "opacity-60" : ""}`}>
          {items.map((design) => (
            <Row key={design.id} design={design} categories={categories} selected={selected.has(design.id)} disabled={Boolean(busy)} onToggle={() => toggle(design)} onEdit={() => setEditing(design)} onActive={(active) => setActive(selectionOf([design]), active)} onArchive={(archived) => archive(design, archived)} onDelete={() => askDelete(design)} onMove={(delta) => move(design, delta)} />
          ))}
        </ul>
      ) : (
        <p className="mt-6">{filtered ? "Na ovoj strani nema motiva." : "Nijedan motiv ne odgovara filteru."}</p>
      )}

      {pages > 1 ? (
        <nav aria-label="Strane" className="mt-6 flex items-center gap-3">
          {filter.page > 1 ? (
            <Link className="btn btn-secondary" href={pageHref(filter, filter.page - 1)}>
              Prethodna
            </Link>
          ) : null}
          <span className="tabular text-[0.9375rem]">
            Strana {filter.page} od {pages}
          </span>
          {filter.page < pages ? (
            <Link className="btn btn-secondary" href={pageHref(filter, filter.page + 1)}>
              Sledeća
            </Link>
          ) : null}
        </nav>
      ) : null}

      {editing ? <DesignEditor key={editing.id} design={editing} category={categories.find((c) => c.slug === editing.category)} onSaved={saved} onClose={() => setEditing(null)} /> : null}
      {confirm ? <Confirm {...confirm} onClose={() => setConfirm(null)} /> : null}
    </div>
  );
}

function Filter({ id, label, value, onChange, options, disabled }) {
  return (
    <label className="field" htmlFor={`dizajni-${id}`}>
      <span className="label">{label}</span>
      <select id={`dizajni-${id}`} className="input" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        {options.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

function Row({ design, categories, selected, disabled, onToggle, onEdit, onActive, onArchive, onDelete, onMove }) {
  const category = categories.find((c) => c.slug === design.category);
  const collection = category?.collections.find((c) => c.slug === design.collection);
  const archived = Boolean(design.archived_at);
  const small = "btn btn-quiet min-h-10 px-2 text-[0.875rem]";
  return (
    <li className={`panel flex gap-3 p-3 ${selected ? "outline outline-2 outline-teal" : ""}`}>
      <label className="flex min-w-9 cursor-pointer items-start justify-center pt-1">
        <input type="checkbox" className="h-5 w-5" checked={selected} onChange={onToggle} disabled={disabled} aria-label={`Označi „${design.name}”`} />
      </label>
      <button type="button" className="h-28 w-24 shrink-0 cursor-pointer bg-white p-1" onClick={onEdit} aria-label={`Otvori „${design.name}”`}>
        <DesignThumb design={design} sizes="96px" />
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="font-semibold leading-tight">{design.name}</p>
        <p className="text-[0.84375rem] text-ink-2">
          {[category?.label, collection?.label, ...themeLabels(collection, design.subcollection)].filter(Boolean).join(" / ")}
          {design.source ? ` · ${design.source.id}` : ""}
        </p>
        <p className="text-[0.84375rem]">
          <b className={design.active ? "text-teal" : ""}>{archived ? "Arhiviran" : design.active ? "Aktivan" : "Neaktivan"}</b>
          {design.category === "zidni-stikeri" ? ` · ${design.recolorable ? "boja po izboru" : "bez izbora boje"}` : ""}
          {design.featured ? " · istaknut" : ""}
        </p>
        {hasWarnings(design) ? <p className="text-[0.84375rem] font-medium text-error">Upozorenja: {warningSummary(design)}</p> : null}
        <div className="-ml-2 mt-auto flex flex-wrap items-center">
          {archived ? (
            <button type="button" className={small} disabled={disabled} onClick={() => onArchive(false)}>
              Vrati iz arhive
            </button>
          ) : (
            <button type="button" className={`${small} font-semibold`} disabled={disabled} onClick={() => onActive(!design.active)}>
              {design.active ? "Deaktiviraj" : "Aktiviraj"}
            </button>
          )}
          <button type="button" className={small} disabled={disabled} onClick={onEdit}>
            Izmeni
          </button>
          {design.active ? (
            <a className={small} href={`/${design.path}`} target="_blank" rel="noreferrer">
              Na sajtu
            </a>
          ) : (
            <a className={small} href={`/admin/designs/pregled?id=${encodeURIComponent(design.id)}`} target="_blank" rel="noreferrer">
              Pregled
            </a>
          )}
          {!archived ? (
            <>
              <button type="button" className={small} disabled={disabled} onClick={() => onMove(-1)} aria-label={`Pomeri „${design.name}” ranije u kolekciji`} title="Ranije u kolekciji">
                ↑
              </button>
              <button type="button" className={small} disabled={disabled} onClick={() => onMove(1)} aria-label={`Pomeri „${design.name}” kasnije u kolekciji`} title="Kasnije u kolekciji">
                ↓
              </button>
              <button type="button" className={small} disabled={disabled} onClick={() => onArchive(true)}>
                Arhiviraj
              </button>
            </>
          ) : null}
          <button type="button" className={small} disabled={disabled} onClick={onDelete}>
            Obriši
          </button>
        </div>
      </div>
    </li>
  );
}

function Confirm({ title, text, action, run, danger, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby="potvrda-naslov" onClose={onClose} className="m-auto w-[min(92vw,30rem)] bg-paper p-6">
      <h2 id="potvrda-naslov" className="font-sans text-[1.125rem] font-semibold tracking-normal">
        {title}
      </h2>
      <p className="mt-3">{text}</p>
      <div className="mt-6 flex flex-wrap gap-2">
        <button type="button" className="btn btn-quiet" onClick={() => ref.current.close()}>
          Otkaži
        </button>
        <button
          type="button"
          className={`btn ${danger ? "btn-secondary text-error" : "btn-primary"}`}
          onClick={() => {
            ref.current.close();
            run();
          }}
        >
          {action}
        </button>
      </div>
    </dialog>
  );
}
