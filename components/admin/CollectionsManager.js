"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { send } from "./send";

const COLLECTIONS = "/api/admin/collections";
const SUBCOLLECTIONS = "/api/admin/subcollections";

/** Admin: categories (collections) of designs and their subcategories. */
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
            <summary className="cursor-pointer font-semibold">Nova kategorija</summary>
            <CollectionForm key={category.collections.length} busy={busy} action="Dodaj kategoriju" onSubmit={(values) => run("POST", COLLECTIONS, { category: category.slug, ...values }, `Kategorija „${values.label}” je dodata.`)} />
          </details>
          <ul className="mt-3 grid gap-3">
            {category.collections.map((collection) => (
              <li key={collection.slug}>
                <details className="panel p-5">
                  <summary className="cursor-pointer">
                    <b>{collection.label}</b> <span className="text-ink-2">· aktivnih {collection.count}{collection.count ? "" : ", ne prikazuje se na sajtu"}</span>
                  </summary>
                  <CollectionForm initial={collection} busy={busy} action="Sačuvaj" onSubmit={(values) => run("PATCH", COLLECTIONS, { category: category.slug, slug: collection.slug, ...values }, "Kategorija je sačuvana.")} />
                  <p className="hint mt-3">
                    Adresa ostaje /{category.slug}/{collection.slug}.
                  </p>
                  <Subcollections category={category.slug} collection={collection} busy={busy} run={run} />
                  <Delete label="Obriši kategoriju" busy={busy} onDelete={() => run("DELETE", COLLECTIONS, { category: category.slug, slug: collection.slug }, `Kategorija „${collection.label}” je obrisana.`)} />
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
        <span className="label">Opis na stranici kategorije</span>
        <textarea id={`${id}-description`} className="input min-h-20" value={values.description} onChange={set("description")} maxLength={500} />
      </label>
      <button type="submit" className="btn btn-primary justify-self-start" disabled={busy}>
        {action}
      </button>
    </form>
  );
}

function Subcollections({ category, collection, busy, run }) {
  const [label, setLabel] = useState("");
  const base = { category, collection: collection.slug };
  const id = useId();
  return (
    <div className="mt-6 border-t border-line pt-4">
      <h3 className="font-sans text-[1rem] font-semibold tracking-normal">Potkategorije</h3>
      <ul className="mt-2 grid gap-2">
        {collection.subcollections.map((sub) => (
          <Subcollection key={`${sub.slug}:${sub.label}`} sub={sub} busy={busy} onSave={(text) => run("PATCH", SUBCOLLECTIONS, { ...base, slug: sub.slug, label: text }, "Potkategorija je sačuvana.")} onDelete={() => run("DELETE", SUBCOLLECTIONS, { ...base, slug: sub.slug }, "Potkategorija je obrisana.")} />
        ))}
      </ul>
      <form
        className="mt-3 flex flex-wrap items-end gap-2"
        onSubmit={async (event) => {
          event.preventDefault();
          if (await run("POST", SUBCOLLECTIONS, { ...base, label }, `Potkategorija „${label}” je dodata.`)) setLabel("");
        }}
      >
        <label className="field" htmlFor={id}>
          <span className="label">Nova potkategorija</span>
          <input id={id} className="input" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} required />
        </label>
        <button type="submit" className="btn btn-secondary" disabled={busy}>
          Dodaj
        </button>
      </form>
    </div>
  );
}

function Subcollection({ sub, busy, onSave, onDelete }) {
  const [label, setLabel] = useState(sub.label);
  return (
    <li className="flex flex-wrap items-center gap-2">
      <input className="input max-w-72" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} aria-label={`Naziv potkategorije ${sub.label}`} />
      <span className="text-[0.875rem] text-ink-2">aktivnih {sub.count}</span>
      {label.trim() && label !== sub.label ? (
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => onSave(label)}>
          Sačuvaj
        </button>
      ) : null}
      <Delete label="Obriši" busy={busy} onDelete={onDelete} />
    </li>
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
