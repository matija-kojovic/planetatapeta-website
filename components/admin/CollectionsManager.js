"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { send } from "./send";
import { subsOf, themesOf } from "./themes";

const COLLECTIONS = "/api/admin/collections";
const SUBCOLLECTIONS = "/api/admin/subcollections";

/** Admin: main collections of designs, their themes and subcategories. */
export default function CollectionsManager({ categories }) {
  const router = useRouter();
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);

  const run = async (method, url, body, okText) => {
    setBusy(true);
    setMessage(null);
    const result = await send(method, url, body);
    setBusy(false);
    setMessage(result.ok ? { type: "ok", text: okText } : { type: "error", text: result.error });
    if (result.ok) router.refresh();
    return result.ok;
  };

  return (
    <div className="mt-6">
      <div role="status" aria-live="polite" className="sticky top-0 z-10 min-h-6 bg-paper py-2">
        {message ? <p className={`notice ${message.type === "ok" ? "notice-ok" : "notice-error"}`}>{message.text}</p> : null}
      </div>
      {categories.map((category) => (
        <section key={category.slug} className="mt-8 border-t border-ink pt-5">
          <h2 className="t-title">{category.label}</h2>
          <details className="panel mt-4 p-5">
            <summary className="cursor-pointer font-semibold">Nova glavna kolekcija</summary>
            <CollectionForm key={category.collections.length} busy={busy} action="Dodaj kolekciju" onSubmit={(values) => run("POST", COLLECTIONS, { category: category.slug, ...values }, `Kolekcija „${values.label}” je dodata.`)} />
          </details>
          <ul className="mt-3 grid gap-3">
            {category.collections.map((collection) => (
              <li key={collection.slug}>
                <details className="panel p-5">
                  <summary className="cursor-pointer">
                    <b>{collection.label}</b> <span className="text-ink-2">· aktivnih {collection.count}{collection.count ? "" : ", ne prikazuje se na sajtu"}</span>
                  </summary>
                  <CollectionForm initial={collection} busy={busy} action="Sačuvaj" onSubmit={(values) => run("PATCH", COLLECTIONS, { category: category.slug, slug: collection.slug, ...values }, "Kolekcija je sačuvana.")} />
                  <p className="hint mt-3">
                    Adresa ostaje /{category.slug}/{collection.slug}.
                  </p>
                  <Themes category={category.slug} collection={collection} busy={busy} run={run} />
                  <Delete label="Obriši kolekciju" busy={busy} onDelete={() => run("DELETE", COLLECTIONS, { category: category.slug, slug: collection.slug }, `Kolekcija „${collection.label}” je obrisana.`)} />
                </details>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function CollectionForm({ initial, busy, action, onSubmit }) {
  const [values, setValues] = useState({ label: initial?.label || "", singular: initial?.singular || "", description: initial?.description || "" });
  const set = (field) => (event) => setValues((v) => ({ ...v, [field]: event.target.value }));
  const id = useId();
  return (
    <form
      className="mt-4 grid gap-4 sm:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(values);
      }}
    >
      <label className="field" htmlFor={`${id}-label`}>
        <span className="label">Naziv</span>
        <input id={`${id}-label`} className="input" value={values.label} onChange={set("label")} maxLength={80} required />
      </label>
      <label className="field" htmlFor={`${id}-singular`}>
        <span className="label">Naziv jednog motiva</span>
        <input id={`${id}-singular`} className="input" value={values.singular} onChange={set("singular")} maxLength={80} />
      </label>
      <label className="field sm:col-span-2" htmlFor={`${id}-description`}>
        <span className="label">Opis na stranici kolekcije</span>
        <textarea id={`${id}-description`} className="input min-h-20" value={values.description} onChange={set("description")} maxLength={500} />
      </label>
      <button type="submit" className="btn btn-primary justify-self-start" disabled={busy}>
        {action}
      </button>
    </form>
  );
}

/** Themes of a main collection, each with its subcategories. */
function Themes({ category, collection, busy, run }) {
  const base = { category, collection: collection.slug };
  const themes = themesOf(collection);
  const row = (entry, kind) => (
    <Entry
      key={`${entry.slug}:${entry.label}:${entry.parent}`}
      entry={entry}
      kind={kind}
      themes={themes}
      busy={busy}
      onSave={(patch) => run("PATCH", SUBCOLLECTIONS, { ...base, slug: entry.slug, ...patch }, `${kind} je sačuvana.`)}
      onDelete={() => run("DELETE", SUBCOLLECTIONS, { ...base, slug: entry.slug }, `${kind} je obrisana.`)}
    />
  );
  return (
    <div className="mt-6 border-t border-line pt-4">
      <h3 className="font-sans text-[1rem] font-semibold tracking-normal">Teme u kolekciji</h3>
      <p className="hint mt-1">Na sajtu su filter „Tema” i vide se samo one sa aktivnim motivima. Potkategorije služe za pretragu i za rad u administraciji.</p>
      <ul className="mt-3 grid gap-3">
        {themes.map((theme) => {
          const subs = subsOf(collection, theme.slug);
          return (
            <li key={theme.slug} className="border-l-2 border-sage pl-4">
              {row(theme, "Tema")}
              <details className="mt-2">
                <summary className="cursor-pointer text-[0.9375rem]">Potkategorije ({subs.length})</summary>
                <div className="mt-2 grid gap-2 pl-4">
                  {subs.map((sub) => row(sub, "Potkategorija"))}
                  <AddEntry label={`Nova potkategorija u temi ${theme.label}`} busy={busy} onAdd={(label) => run("POST", SUBCOLLECTIONS, { ...base, parent: theme.slug, label }, `Potkategorija „${label}” je dodata.`)} />
                </div>
              </details>
            </li>
          );
        })}
      </ul>
      <AddEntry label="Nova tema" busy={busy} onAdd={(label) => run("POST", SUBCOLLECTIONS, { ...base, label }, `Tema „${label}” je dodata.`)} />
    </div>
  );
}

function AddEntry({ label, busy, onAdd }) {
  const [text, setText] = useState("");
  const id = useId();
  return (
    <form
      className="mt-3 flex flex-wrap items-end gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        if (await onAdd(text)) setText("");
      }}
    >
      <label className="field" htmlFor={id}>
        <span className="label">{label}</span>
        <input id={id} className="input" value={text} onChange={(e) => setText(e.target.value)} maxLength={80} required />
      </label>
      <button type="submit" className="btn btn-secondary" disabled={busy}>
        Dodaj
      </button>
    </form>
  );
}

/** One theme or subcategory: its name and, for a subcategory, the theme it belongs to. */
function Entry({ entry, kind, themes, busy, onSave, onDelete }) {
  const [label, setLabel] = useState(entry.label);
  const [parent, setParent] = useState(entry.parent);
  const changed = label.trim() && (label !== entry.label || parent !== entry.parent);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input className="input max-w-72" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} aria-label={`${kind}, naziv: ${entry.label}`} />
      {entry.parent ? (
        <select className="input max-w-64" value={parent} onChange={(e) => setParent(e.target.value)} aria-label={`Tema potkategorije ${entry.label}`}>
          {themes.map((t) => (
            <option key={t.slug} value={t.slug}>
              {t.label}
            </option>
          ))}
        </select>
      ) : null}
      <span className="text-[0.875rem] text-ink-2">aktivnih {entry.count}</span>
      {changed ? (
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => onSave({ label, ...(entry.parent ? { parent } : {}) })}>
          Sačuvaj
        </button>
      ) : null}
      <Delete label="Obriši" busy={busy} onDelete={onDelete} />
    </div>
  );
}

function Delete({ label, busy, onDelete }) {
  const [asked, setAsked] = useState(false);
  if (!asked) {
    return (
      <button type="button" className="btn btn-quiet" onClick={() => setAsked(true)}>
        {label}
      </button>
    );
  }
  return (
    <span className="inline-flex gap-2">
      <button
        type="button"
        className="btn btn-secondary text-error"
        disabled={busy}
        onClick={() => {
          setAsked(false);
          onDelete();
        }}
      >
        Da, obriši
      </button>
      <button type="button" className="btn btn-quiet" onClick={() => setAsked(false)}>
        Otkaži
      </button>
    </span>
  );
}
