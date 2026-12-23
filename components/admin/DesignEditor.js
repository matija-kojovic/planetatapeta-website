"use client";

import { useEffect, useId, useRef, useState } from "react";
import DesignWarnings, { DesignThumb } from "./DesignWarnings";
import { send, shrink } from "./send";
import { splitTheme, subsOf, themesOf } from "./themes";

const fromDesign = (d) => ({
  name: d.name,
  alt: d.alt,
  collection: d.collection,
  subcollection: d.subcollection || "",
  tags: d.tags.join(", "),
  synonyms: d.synonyms.join(", "),
  featured: d.featured,
  recolorable: d.recolorable,
});

/** Edits one design in a dialog. onSaved(design, text) is called only after the server confirmed the change. */
export default function DesignEditor({ design: opened, category, onSaved, onClose }) {
  const dialogRef = useRef(null);
  const [design, setDesign] = useState(opened);
  const [values, setValues] = useState(() => fromDesign(opened));
  const [busy, setBusy] = useState(null); // "save" | "image"
  const [message, setMessage] = useState(null);
  const id = useId();

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const collection = category.collections.find((c) => c.slug === values.collection);
  const { theme, sub } = splitTheme(collection, values.subcollection);
  const subs = subsOf(collection, theme);
  const setSubcollection = (subcollection) => setValues((v) => ({ ...v, subcollection }));
  const set = (field) => (event) => setValues((v) => ({ ...v, [field]: event.target.type === "checkbox" ? event.target.checked : event.target.value }));
  const stickers = category.slug === "zidni-stikeri";

  const finish = (result, text) => {
    setBusy(null);
    if (!result.ok) return setMessage({ type: "error", text: result.error });
    const saved = { ...result.data.design, source: design.source };
    setDesign(saved);
    setMessage({ type: "ok", text });
    onSaved(saved, text);
  };

  const save = async (event) => {
    event.preventDefault();
    setBusy("save");
    setMessage(null);
    const result = await send("PATCH", "/api/admin/designs", { id: design.id, version: design.version, ...values });
    if (result.ok) setValues(fromDesign(result.data.design));
    finish(result, "Izmene su sačuvane.");
  };

  const replaceImage = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy("image");
    setMessage(null);
    let form;
    try {
      form = new FormData();
      form.set("file", await shrink(file));
    } catch (error) {
      setBusy(null);
      setMessage({ type: "error", text: `Slika nije zamenjena: ${error.message}.` });
      return;
    }
    form.set("id", design.id);
    form.set("version", design.version);
    form.set("recolorable", values.recolorable ? "1" : "0");
    finish(await send("PUT", "/api/admin/designs", form), "Slika je zamenjena.");
  };

  return (
    <dialog ref={dialogRef} aria-labelledby={`${id}-title`} onClose={onClose} className="m-auto max-h-[94dvh] w-[min(96vw,64rem)] max-w-none bg-paper p-0">
      <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-3">
        <h2 id={`${id}-title`} className="font-sans text-[1.0625rem] font-semibold tracking-normal">
          {design.name}
        </h2>
        <button type="button" className="btn btn-quiet" onClick={() => dialogRef.current?.close()}>
          Zatvori
        </button>
      </div>
      <div className="grid gap-6 p-5 md:grid-cols-2">
        <div className="grid content-start gap-4">
          <div className="h-[min(60vh,26rem)] bg-white p-4">
            <DesignThumb design={design} />
          </div>
          <div className="flex flex-wrap gap-2">
            <label className={`btn btn-secondary ${busy ? "opacity-50" : ""}`}>
              {busy === "image" ? "Priprema slike…" : "Zameni sliku"}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={Boolean(busy)} onChange={replaceImage} />
            </label>
            <a className="btn btn-quiet" href={`/admin/designs/pregled?id=${encodeURIComponent(design.id)}`} target="_blank" rel="noreferrer">
              {stickers ? "Pregled sa bojama" : "Pregled stranice"}
            </a>
          </div>
          <DesignWarnings design={design} />
        </div>

        <form onSubmit={save} className="grid content-start gap-4">
          <Text id={`${id}-name`} label="Naziv" value={values.name} onChange={set("name")} maxLength={120} required />
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="field sm:col-span-2" htmlFor={`${id}-collection`}>
              <span className="label">Glavna kolekcija</span>
              <select id={`${id}-collection`} className="input" value={values.collection} onChange={(e) => setValues((v) => ({ ...v, collection: e.target.value, subcollection: "" }))}>
                {category.collections.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field" htmlFor={`${id}-theme`}>
              <span className="label">Tema</span>
              <select id={`${id}-theme`} className="input" value={theme} onChange={(e) => setSubcollection(e.target.value)} disabled={!themesOf(collection).length}>
                <option value="">Bez teme</option>
                {themesOf(collection).map((s) => (
                  <option key={s.slug} value={s.slug}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field" htmlFor={`${id}-sub`}>
              <span className="label">Potkategorija</span>
              <select id={`${id}-sub`} className="input" value={sub} onChange={(e) => setSubcollection(e.target.value || theme)} disabled={!subs.length}>
                <option value="">Bez potkategorije</option>
                {subs.map((s) => (
                  <option key={s.slug} value={s.slug}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="field" htmlFor={`${id}-alt`}>
            <span className="label">Alt tekst (opis slike)</span>
            <textarea id={`${id}-alt`} className="input min-h-24" value={values.alt} onChange={set("alt")} maxLength={300} />
            <span className="hint">Obavezan za aktivaciju. Opišite šta je na slici.</span>
          </label>
          <Text id={`${id}-tags`} label="Tagovi" hint="Odvojite zarezom." value={values.tags} onChange={set("tags")} />
          <Text id={`${id}-synonyms`} label="Sinonimi za pretragu" hint="Odvojite zarezom. Ne prikazuju se na sajtu." value={values.synonyms} onChange={set("synonyms")} />
          {stickers ? (
            <label className="flex min-h-11 items-start gap-2.5">
              <input type="checkbox" className="mt-1" checked={values.recolorable} onChange={set("recolorable")} />
              <span>
                Boja po izboru
                <span className="hint block">Kupac bira boju folije. Slika mora biti crtež u jednoj boji.</span>
              </span>
            </label>
          ) : null}
          <label className="flex min-h-11 items-center gap-2.5">
            <input type="checkbox" checked={values.featured} onChange={set("featured")} />
            Istaknuto na početnoj (kada je aktivan)
          </label>
          <p className="hint break-all">Adresa na sajtu se ne menja: /{design.path}</p>
          <div role="status" aria-live="polite">
            {message ? <p className={`notice ${message.type === "ok" ? "notice-ok" : "notice-error"}`}>{message.text}</p> : null}
          </div>
          <button type="submit" className="btn btn-primary" disabled={Boolean(busy)}>
            {busy === "save" ? "Čuvanje…" : "Sačuvaj izmene"}
          </button>
        </form>
      </div>
    </dialog>
  );
}

function Text({ id, label, hint, ...input }) {
  return (
    <label className="field" htmlFor={id}>
      <span className="label">{label}</span>
      <input id={id} className="input" {...input} />
      {hint ? <span className="hint">{hint}</span> : null}
    </label>
  );
}
