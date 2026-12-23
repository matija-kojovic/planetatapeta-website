"use client";

import { useId, useState } from "react";
import { send, shrink } from "./send";
import { splitTheme, subsOf, themesOf } from "./themes";

/** Adds one or more designs from pictures. They start inactive. onAdded() after at least one was saved. */
export default function NewDesign({ categories, initial, onAdded, onClose }) {
  const [categorySlug, setCategorySlug] = useState(initial.category || "zidni-stikeri");
  const category = categories.find((c) => c.slug === categorySlug);
  const [collectionSlug, setCollectionSlug] = useState(initial.collection || "");
  const collection = category.collections.find((c) => c.slug === collectionSlug) || category.collections[0];
  const [sub, setSub] = useState(initial.subcollection || "");
  const { theme, sub: narrow } = splitTheme(collection, sub);
  const [name, setName] = useState("");
  const [alt, setAlt] = useState("");
  const [tags, setTags] = useState("");
  const [recolorable, setRecolorable] = useState(true);
  const [files, setFiles] = useState([]);
  const [progress, setProgress] = useState(null);
  const [message, setMessage] = useState(null);
  const id = useId();
  const stickers = categorySlug === "zidni-stikeri";
  const several = files.length > 1;

  const submit = async (event) => {
    event.preventDefault();
    const fileInput = event.currentTarget.elements.namedItem("files");
    setMessage(null);
    const failed = [];
    for (const [i, file] of files.entries()) {
      setProgress(`Dodavanje ${i + 1} od ${files.length}…`);
      try {
        const form = new FormData();
        form.set("file", await shrink(file));
        form.set("category", categorySlug);
        form.set("collection", collection.slug);
        form.set("subcollection", collection.subcollections.some((s) => s.slug === sub) ? sub : "");
        form.set("tags", tags);
        form.set("recolorable", stickers && recolorable ? "1" : "0");
        if (!several) {
          form.set("name", name);
          form.set("alt", alt);
        }
        const result = await send("POST", "/api/admin/designs", form);
        if (!result.ok) failed.push(`${file.name}: ${result.error}`);
      } catch (error) {
        failed.push(`${file.name}: ${error.message}`);
      }
    }
    setProgress(null);
    const added = files.length - failed.length;
    setMessage({
      type: failed.length ? "error" : "ok",
      text: failed.length ? `Dodato ${added} od ${files.length}. Nije dodato: ${failed.join("; ")}` : added === 1 ? "Motiv je dodat kao neaktivan." : `Dodato: ${added}. Svi su neaktivni.`,
    });
    if (added) {
      setFiles([]);
      setName("");
      setAlt("");
      fileInput.value = "";
      onAdded();
    }
  };

  return (
    <form onSubmit={submit} className="panel mt-5 grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
      <h2 className="font-sans text-[1.0625rem] font-semibold tracking-normal sm:col-span-2 lg:col-span-3">Novi motiv</h2>
      <Select id={`${id}-cat`} label="Vrsta" value={categorySlug} onChange={setCategorySlug} options={categories} />
      <Select id={`${id}-col`} label="Glavna kolekcija" value={collection?.slug || ""} onChange={setCollectionSlug} options={category.collections} />
      <Select id={`${id}-theme`} label="Tema" value={theme} onChange={setSub} options={[{ slug: "", label: "Bez teme" }, ...themesOf(collection)]} />
      <Select id={`${id}-sub`} label="Potkategorija" value={narrow} onChange={(value) => setSub(value || theme)} options={[{ slug: "", label: "Bez potkategorije" }, ...subsOf(collection, theme)]} />
      <label className="field sm:col-span-2 lg:col-span-3" htmlFor={`${id}-files`}>
        <span className="label">Slika (može i više odjednom)</span>
        <input id={`${id}-files`} name="files" type="file" multiple required accept="image/jpeg,image/png,image/webp" className="input py-2" onChange={(e) => setFiles([...e.target.files])} />
      </label>
      {several ? (
        <p className="hint sm:col-span-2 lg:col-span-3">Više slika dobija nazive „{collection?.singular || "Motiv"} 01”, „02”… Naziv i alt tekst unesite posle, uz svaki motiv; bez alt teksta aktivacija nije moguća.</p>
      ) : (
        <>
          <label className="field" htmlFor={`${id}-name`}>
            <span className="label">Naziv</span>
            <input id={`${id}-name`} className="input" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field sm:col-span-2" htmlFor={`${id}-alt`}>
            <span className="label">Alt tekst (opis slike)</span>
            <input id={`${id}-alt`} className="input" value={alt} maxLength={300} onChange={(e) => setAlt(e.target.value)} />
          </label>
        </>
      )}
      <label className="field sm:col-span-2" htmlFor={`${id}-tags`}>
        <span className="label">Tagovi, odvojeni zarezom</span>
        <input id={`${id}-tags`} className="input" value={tags} onChange={(e) => setTags(e.target.value)} />
      </label>
      {stickers ? (
        <label className="flex min-h-11 items-center gap-2.5 self-end">
          <input type="checkbox" checked={recolorable} onChange={(e) => setRecolorable(e.target.checked)} />
          Boja po izboru
        </label>
      ) : null}
      <div role="status" aria-live="polite" className="sm:col-span-2 lg:col-span-3">
        {message ? <p className={`notice ${message.type === "ok" ? "notice-ok" : "notice-error"}`}>{message.text}</p> : null}
      </div>
      <div className="flex gap-2 sm:col-span-2 lg:col-span-3">
        <button type="submit" className="btn btn-primary" disabled={Boolean(progress) || !files.length || !collection}>
          {progress || "Dodaj kao neaktivan"}
        </button>
        <button type="button" className="btn btn-quiet" onClick={onClose} disabled={Boolean(progress)}>
          Zatvori
        </button>
      </div>
    </form>
  );
}

function Select({ id, label, value, onChange, options }) {
  return (
    <label className="field" htmlFor={id}>
      <span className="label">{label}</span>
      <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.slug} value={o.slug}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
