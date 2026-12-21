"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";

// Admin: collections and designs. The server data (props) is the source of
// truth: every change is sent to the API and the page is then refreshed.

const MAX_SIDE = 2000;
const UPLOAD_LIMIT = 4 * 1024 * 1024;

async function send(method, url, body) {
  try {
    const isForm = body instanceof FormData;
    const response = await fetch(url, {
      method,
      headers: body && !isForm ? { "Content-Type": "application/json" } : undefined,
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    });
    const data = await response.json().catch(() => ({}));
    return response.ok ? { ok: true, data } : { ok: false, error: data.error || "Čuvanje nije uspelo." };
  } catch {
    return { ok: false, error: "Nema veze sa serverom. Pokušajte ponovo." };
  }
}

/** Shrinks a photo in the browser so it fits the upload limit; small files are sent as they are. */
async function shrink(file) {
  if (file.size <= 1.5 * 1024 * 1024) return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d");
  context.fillStyle = "#ffffff"; // transparent areas become white, as on the site
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
}

export default function DesignsManager({ categories }) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [categorySlug, setCategorySlug] = useState(categories[0].slug);
  const [message, setMessage] = useState(null); // { type: "ok" | "error", text }
  const [busy, setBusy] = useState(null); // what is being saved, for disabled states

  const category = categories.find((c) => c.slug === categorySlug);
  const allCollections = category.collections;

  /** Runs one API call, reports the result and reloads the server data. */
  const run = async (key, request, okText) => {
    setBusy(key);
    setMessage(null);
    const result = await request();
    setBusy(null);
    if (!result.ok) {
      setMessage({ type: "error", text: result.error });
      return false;
    }
    if (okText) setMessage({ type: "ok", text: okText });
    startRefresh(() => router.refresh());
    return true;
  };

  return (
    <div className="mt-8">
      <div role="tablist" aria-label="Kategorija" className="flex flex-wrap gap-2">
        {categories.map((c) => (
          <button
            key={c.slug}
            type="button"
            role="tab"
            aria-selected={c.slug === categorySlug}
            className={`btn ${c.slug === categorySlug ? "btn-primary" : "btn-secondary"}`}
            onClick={() => {
              setCategorySlug(c.slug);
              setMessage(null);
            }}
          >
            {c.label}
          </button>
        ))}
      </div>

      <div role="status" aria-live="polite" className="mt-4 min-h-6">
        {message ? <p className={`notice ${message.type === "ok" ? "notice-ok" : "notice-error"}`}>{message.text}</p> : refreshing ? <p className="t-small text-ink-2">Osvežavanje…</p> : null}
      </div>

      <NewCollection key={categorySlug} category={category} busy={busy} run={run} />

      {allCollections.map((collection) => (
        <CollectionSection key={`${categorySlug}/${collection.slug}`} category={category} collection={collection} busy={busy} run={run} setMessage={setMessage} />
      ))}
    </div>
  );
}

function NewCollection({ category, busy, run }) {
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState({ label: "", singular: "", description: "" });
  const id = useId();
  if (!open) {
    return (
      <button type="button" className="btn btn-secondary mt-2" onClick={() => setOpen(true)}>
        Nova kolekcija
      </button>
    );
  }
  const submit = async (event) => {
    event.preventDefault();
    const ok = await run("new-collection", () => send("POST", "/api/admin/collections", { category: category.slug, ...values }), `Kolekcija „${values.label}” je dodata.`);
    if (ok) {
      setOpen(false);
      setValues({ label: "", singular: "", description: "" });
    }
  };
  return (
    <form onSubmit={submit} className="panel mt-2 grid gap-4 p-5 sm:grid-cols-2">
      <p className="t-label sm:col-span-2">Nova kolekcija: {category.label}</p>
      <CollectionFields id={id} values={values} setValues={setValues} />
      <div className="flex gap-2 sm:col-span-2">
        <button type="submit" className="btn btn-primary" disabled={busy === "new-collection" || !values.label.trim()}>
          {busy === "new-collection" ? "Čuvanje…" : "Dodaj kolekciju"}
        </button>
        <button type="button" className="btn btn-quiet" onClick={() => setOpen(false)}>
          Otkaži
        </button>
      </div>
    </form>
  );
}

function CollectionFields({ id, values, setValues }) {
  const set = (field) => (event) => setValues((v) => ({ ...v, [field]: event.target.value }));
  return (
    <>
      <label className="field" htmlFor={`${id}-label`}>
        <span className="label">Naziv (množina)</span>
        <input id={`${id}-label`} className="input" value={values.label} onChange={set("label")} maxLength={80} required placeholder="npr. Stikeri u boji po izboru" />
      </label>
      <label className="field" htmlFor={`${id}-singular`}>
        <span className="label">Naziv jednog dizajna</span>
        <input id={`${id}-singular`} className="input" value={values.singular} onChange={set("singular")} maxLength={80} placeholder="npr. Stiker u boji" />
        <span className="hint">Novi dizajni dobijaju ime „{values.singular || values.label || "Naziv"} 01”, „… 02”…</span>
      </label>
      <label className="field sm:col-span-2" htmlFor={`${id}-description`}>
        <span className="label">Opis</span>
        <textarea id={`${id}-description`} className="input min-h-20" value={values.description} onChange={set("description")} maxLength={500} />
      </label>
    </>
  );
}

function CollectionSection({ category, collection, busy, run, setMessage }) {
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState({ label: collection.label, singular: collection.singular, description: collection.description });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [progress, setProgress] = useState(null);
  const fileRef = useRef(null);
  const id = useId();
  const key = `${category.slug}/${collection.slug}`;
  const designs = collection.designs;

  const saveCollection = async (event) => {
    event.preventDefault();
    const ok = await run(`edit-${key}`, () => send("PATCH", "/api/admin/collections", { category: category.slug, slug: collection.slug, ...values }), "Kolekcija je sačuvana.");
    if (ok) setEditing(false);
  };

  const removeCollection = () =>
    run(`delete-${key}`, () => send("DELETE", "/api/admin/collections", { category: category.slug, slug: collection.slug }), `Kolekcija „${collection.label}” je obrisana.`);

  const upload = async (event) => {
    const files = [...(event.target.files || [])];
    event.target.value = "";
    if (!files.length) return;
    const failed = [];
    for (let i = 0; i < files.length; i++) {
      setProgress(`Otpremanje ${i + 1} od ${files.length}…`);
      let file;
      try {
        file = await shrink(files[i]);
      } catch {
        failed.push(`${files[i].name}: slika ne može da se pročita`);
        continue;
      }
      if (file.size > UPLOAD_LIMIT) {
        failed.push(`${files[i].name}: slika je prevelika`);
        continue;
      }
      const form = new FormData();
      form.set("file", file);
      form.set("category", category.slug);
      form.set("collection", collection.slug);
      const result = await send("POST", "/api/admin/designs", form);
      if (!result.ok) failed.push(`${files[i].name}: ${result.error}`);
    }
    setProgress(null);
    await run(`upload-${key}`, async () => ({ ok: true }));
    const added = files.length - failed.length;
    setMessage(
      failed.length
        ? { type: "error", text: `Dodato ${added} od ${files.length}. Nije dodato: ${failed.join("; ")}` }
        : { type: "ok", text: added === 1 ? "Dizajn je dodat." : `Dodato je ${added} dizajna.` },
    );
  };

  const move = (index, delta) => {
    const ids = designs.map((d) => d.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(index + delta, 0, moved);
    return run(`order-${key}`, () => send("PATCH", "/api/admin/designs", { reorder: { category: category.slug, collection: collection.slug, ids } }));
  };

  return (
    <section aria-labelledby={`${id}-title`} className="mt-10 border-t border-line pt-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="t-title">
            {collection.label}
          </h2>
          <p className="t-small text-ink-2">
            {designs.length === 1 ? "1 dizajn" : `${designs.length} dizajna`}
            {designs.length === 0 ? " · prazna kolekcija se ne prikazuje na sajtu" : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary" disabled={Boolean(progress)} onClick={() => fileRef.current?.click()}>
            {progress || "Dodaj slike"}
          </button>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" tabIndex={-1} aria-hidden="true" onChange={upload} />
          <button type="button" className="btn btn-secondary" onClick={() => setEditing((v) => !v)} aria-expanded={editing}>
            Izmeni kolekciju
          </button>
          {designs.length === 0 ? (
            confirmDelete ? (
              <>
                <button type="button" className="btn btn-secondary text-error" disabled={busy === `delete-${key}`} onClick={removeCollection}>
                  Da, obriši
                </button>
                <button type="button" className="btn btn-quiet" onClick={() => setConfirmDelete(false)}>
                  Otkaži
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-quiet" onClick={() => setConfirmDelete(true)}>
                Obriši kolekciju
              </button>
            )
          ) : null}
        </div>
      </div>

      {editing ? (
        <form onSubmit={saveCollection} className="panel mt-4 grid gap-4 p-5 sm:grid-cols-2">
          <CollectionFields id={id} values={values} setValues={setValues} />
          <p className="hint sm:col-span-2">Adresa kolekcije na sajtu ostaje ista (/{category.slug}/{collection.slug}).</p>
          <div className="flex gap-2 sm:col-span-2">
            <button type="submit" className="btn btn-primary" disabled={busy === `edit-${key}`}>
              {busy === `edit-${key}` ? "Čuvanje…" : "Sačuvaj"}
            </button>
            <button type="button" className="btn btn-quiet" onClick={() => setEditing(false)}>
              Otkaži
            </button>
          </div>
        </form>
      ) : null}

      {designs.length ? (
        <ul className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {designs.map((design, index) => (
            <DesignCard
              key={design.id}
              design={design}
              index={index}
              count={designs.length}
              category={category}
              collections={category.collections}
              collection={collection}
              busy={busy}
              run={run}
              move={move}
            />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function DesignCard({ design, index, count, category, collections, collection, busy, run, move }) {
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [name, setName] = useState(design.name);
  const [target, setTarget] = useState(collection.slug);
  const id = useId();
  const key = design.id;
  const saving = busy === key;

  const patch = (body, okText) => run(key, () => send("PATCH", "/api/admin/designs", { id: design.id, ...body }), okText);

  const save = async (event) => {
    event.preventDefault();
    const ok = await patch({ name, collection: target }, target !== collection.slug ? "Dizajn je premešten." : "Dizajn je sačuvan.");
    if (ok) setEditing(false);
  };

  return (
    <li className="panel flex min-w-0 flex-col overflow-hidden">
      <a href={design.href} target="_blank" rel="noreferrer" className="relative block aspect-[4/3] bg-board" title="Otvori na sajtu">
        <Image src={design.src} alt={design.name} fill sizes="(min-width: 1024px) 18vw, 45vw" className="object-contain p-2" style={{ backgroundColor: design.color }} />
      </a>
      <div className="flex flex-1 flex-col gap-2 p-3">
        <p className="m-0 font-semibold leading-tight">{design.name}</p>

        <label className="flex min-h-9 items-center gap-2 text-[0.875rem]">
          <input type="checkbox" checked={design.featured} disabled={saving} onChange={(e) => patch({ featured: e.target.checked })} />
          Istaknuto na početnoj
        </label>
        {category.slug === "zidni-stikeri" ? (
          <label className="flex min-h-9 items-center gap-2 text-[0.875rem]">
            <input type="checkbox" checked={design.recolorable} disabled={saving} onChange={(e) => patch({ recolorable: e.target.checked })} />
            Boja po izboru
          </label>
        ) : null}

        {editing ? (
          <form onSubmit={save} className="grid gap-2">
            <label className="field" htmlFor={`${id}-name`}>
              <span className="label">Naziv</span>
              <input id={`${id}-name`} className="input min-h-10 py-1.5" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} required />
            </label>
            <label className="field" htmlFor={`${id}-collection`}>
              <span className="label">Kolekcija</span>
              <select id={`${id}-collection`} className="input min-h-10 py-1.5" value={target} onChange={(e) => setTarget(e.target.value)}>
                {collections.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex gap-1">
              <button type="submit" className="btn btn-primary min-h-10 px-3 text-[0.875rem]" disabled={saving}>
                Sačuvaj
              </button>
              <button type="button" className="btn btn-quiet min-h-10 px-2 text-[0.875rem]" onClick={() => setEditing(false)}>
                Otkaži
              </button>
            </div>
          </form>
        ) : confirmDelete ? (
          <div className="grid gap-1">
            <p className="t-micro m-0">Obrisati „{design.name}”? Slika se trajno briše.</p>
            <div className="flex gap-1">
              <button type="button" className="btn btn-secondary min-h-10 px-3 text-[0.875rem] text-error" disabled={saving} onClick={() => run(key, () => send("DELETE", `/api/admin/designs?id=${encodeURIComponent(design.id)}`), `„${design.name}” je obrisan.`)}>
                Obriši
              </button>
              <button type="button" className="btn btn-quiet min-h-10 px-2 text-[0.875rem]" onClick={() => setConfirmDelete(false)}>
                Otkaži
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-auto flex flex-wrap items-center gap-1">
            <button type="button" className="btn btn-quiet min-h-10 px-2 text-[0.875rem]" aria-label={`Pomeri „${design.name}” ranije`} disabled={index === 0 || Boolean(busy)} onClick={() => move(index, -1)}>
              ←
            </button>
            <button type="button" className="btn btn-quiet min-h-10 px-2 text-[0.875rem]" aria-label={`Pomeri „${design.name}” kasnije`} disabled={index === count - 1 || Boolean(busy)} onClick={() => move(index, 1)}>
              →
            </button>
            <button type="button" className="btn btn-quiet min-h-10 px-2 text-[0.875rem]" onClick={() => setEditing(true)}>
              Izmeni
            </button>
            <button type="button" className="btn btn-quiet min-h-10 px-2 text-[0.875rem]" onClick={() => setConfirmDelete(true)}>
              Obriši
            </button>
          </div>
        )}
      </div>
    </li>
  );
}
