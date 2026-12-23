// Imports the reviewed sticker catalogue into the admin. Every design starts inactive.
//
//   node scripts/import-stickers.mjs --catalogue <folder> --private <folder> [--dry-run] [--limit 20 | --ids stk-0001,stk-0002] [--batch name]
//   node scripts/import-stickers.mjs --private <folder> --rollback <batch> [--confirm]
//
// --catalogue  folder with katalog.json; the original pictures are only read
// --private    folder outside the repository for the record of the import (designs, files, reasons)
// --dry-run    prepares every picture and prints the counts, without writing to the database or Storage
//
// It can be stopped and started again: a motif that is already in the database, or was
// ever deleted in the admin, is skipped, and nothing edited in the admin is overwritten.
// SUPABASE_URL and SUPABASE_SECRET_KEY come from the environment or .env.local.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { prepareFoil } from "../lib/images.js";
import { slugify } from "../lib/slug.js";

const { values: args } = parseArgs({
  options: {
    catalogue: { type: "string" },
    private: { type: "string" },
    batch: { type: "string", default: `stikeri-${new Date().toISOString().slice(0, 10)}` },
    limit: { type: "string" },
    ids: { type: "string" },
    "dry-run": { type: "boolean", default: false },
    rollback: { type: "string" },
    confirm: { type: "boolean", default: false },
  },
});

const CATEGORY = "zidni-stikeri";
const BUCKET = "images";
const GROUP = 8; // pictures prepared and uploaded at the same time

/** The name or description mentions a colour, although the customer picks it. */
const COLOUR = /(^|[^\p{L}])(crn|bel|crven|plav|zelen|žut|roze|ružičast|ljubičast|narandžast|braon|siv|zlatn|srebrn|tirkizn|bež|krem|oker|bordo)\p{L}{0,4}(?=$|[^\p{L}])/iu;

const fail = (text) => {
  console.error(text);
  process.exit(1);
};
if (!args.private) fail("Nedostaje --private.");
if (!args.rollback && !args.catalogue) fail("Nedostaje --catalogue.");
if (path.resolve(args.private).startsWith(path.resolve(import.meta.dirname, "..") + path.sep)) fail("--private mora biti van repozitorijuma.");

if (fs.existsSync(".env.local")) process.loadEnvFile(".env.local"); // does not replace variables that are already set
const { SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) fail("Nedostaju SUPABASE_URL i SUPABASE_SECRET_KEY.");
const db = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const unwrap = ({ data, error }, action) => {
  if (error) throw new Error(`${action}: ${error.message}`);
  return data;
};

/** All rows of a query, in steps, so the API's row limit cannot cut the list short. */
async function readAll(query, action) {
  const rows = [];
  for (;;) {
    const part = unwrap(await query().range(rows.length, rows.length + 499), action);
    rows.push(...part);
    if (part.length < 500) return rows;
  }
}

fs.mkdirSync(args.private, { recursive: true, mode: 0o700 });
const recordPath = (batch) => path.join(args.private, `uvoz-${batch}.json`);
const readRecord = (batch) => (fs.existsSync(recordPath(batch)) ? JSON.parse(fs.readFileSync(recordPath(batch), "utf8")) : { batch, project: new URL(SUPABASE_URL).host, items: {} });
function writeRecord(record) {
  const temporary = `${recordPath(record.batch)}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(record, null, 1), { mode: 0o600 });
  fs.renameSync(temporary, recordPath(record.batch));
}

if (args.rollback) await rollback(args.rollback);
else await run();

// ── Import ───────────────────────────────────────────────────────────────────

/** Reasons written during the review → the kinds of warnings the admin filters by. */
function warningType(text) {
  if (/duplikat/i.test(text)) return "duplicate";
  if (/prikladn/i.test(text)) return "content";
  if (/prava|zaštićen|podseća na|poznat|identitet|vodeni žig/i.test(text)) return "rights";
  if (/nije sigurna|jasan|jasno|naziv/i.test(text)) return "description";
  return "quality";
}

function warningsOf(motif) {
  const texts = [...motif.razlozi, ...motif.napomene_o_kvalitetu].map((t) => (t.startsWith("dentitet") ? `I${t}` : t));
  const warnings = texts.map((text) => ({ type: warningType(text), text }));
  if (COLOUR.test(motif.naziv) || COLOUR.test(motif.alt)) warnings.push({ type: "description", text: "Naziv ili opis pominje boju, a kupac bira boju folije. Proverite tekst." });
  return warnings;
}

async function run() {
  const { motivi: motifs } = JSON.parse(fs.readFileSync(path.join(args.catalogue, "katalog.json"), "utf8"));
  if (new Set(motifs.map((m) => m.id)).size !== motifs.length || new Set(motifs.map((m) => m.sha256)).size !== motifs.length) fail("Katalog ima ponovljene oznake ili heševe.");

  let chosen = motifs;
  if (args.ids) {
    const ids = args.ids.split(",");
    chosen = motifs.filter((m) => ids.includes(m.id));
    if (chosen.length !== ids.length) fail("Neka od traženih oznaka ne postoji u katalogu.");
  } else if (args.limit) {
    // Spread over the whole catalogue, so a trial covers different kinds of pictures.
    const count = Math.min(Number(args.limit), motifs.length);
    if (!Number.isInteger(count) || count < 1) fail("Neispravan --limit.");
    chosen = Array.from({ length: count }, (_, i) => motifs[Math.floor((i * motifs.length) / count)]);
  }

  const dry = args["dry-run"];
  let known;
  try {
    known = await readAll(() => db.from("design_sources").select("source_id, sha256, design_id, deleted_at").order("source_id"), "read sources");
  } catch (error) {
    if (!dry) throw error;
    console.log("Tabela izvora još ne postoji; probni prolaz pretpostavlja praznu bazu.");
    known = [];
  }
  const knownIds = new Map(known.map((s) => [s.source_id, s]));
  const knownHashes = new Set(known.map((s) => s.sha256));

  const record = readRecord(args.batch);
  if (record.project !== new URL(SUPABASE_URL).host) fail(`Zapis ${args.batch} pripada drugoj bazi (${record.project}).`);
  if (!dry) await ensureCollections(motifs);
  const totals = { izabrano: chosen.length, uvezeno: 0, preskoceno: 0, neuspelo: 0, bojaPoIzboru: 0, izuzeci: 0, bajtova: 0 };
  const note = (motif, entry) => {
    record.items[motif.id] = { ...record.items[motif.id], ...entry, at: new Date().toISOString() };
  };
  const skip = (motif, reason) => {
    totals.preskoceno++;
    if (!dry && record.items[motif.id]?.status !== "imported") note(motif, { status: "skipped", reason });
    if (reason !== "već je u bazi") console.log(`preskočen ${motif.id}: ${reason}`);
  };
  const failed = (motif, error) => {
    totals.neuspelo++;
    if (!dry) note(motif, { status: "failed", reason: error.message });
    console.error(`GREŠKA ${motif.id}: ${error.message}`);
  };

  for (let start = 0; start < chosen.length; start += GROUP) {
    const group = await Promise.all(
      chosen.slice(start, start + GROUP).map(async (motif) => {
        const before = knownIds.get(motif.id);
        if (before) return skip(motif, before.design_id ? "već je u bazi" : "obrisan je u adminu, ne vraća se");
        if (knownHashes.has(motif.sha256)) return skip(motif, "ista slika je već uvezena pod drugom oznakom");
        try {
          const file = motif.izvorne_putanje[0];
          if (!fs.existsSync(file)) return skip(motif, "original ne postoji");
          const bytes = fs.readFileSync(file);
          if (crypto.createHash("sha256").update(bytes).digest("hex") !== motif.sha256) return skip(motif, "original je izmenjen posle pregleda");
          return { motif, image: await prepareFoil(bytes) };
        } catch (error) {
          failed(motif, error);
        }
      }),
    );
    const ready = group.filter(Boolean);
    if (!dry && ready.length) {
      // The file names are on disk before the first upload, so an interrupted run leaves nothing unaccounted for.
      for (const item of ready) {
        const name = record.items[item.motif.id]?.files?.[0]?.replace(/\.webp$/, "") || `designs/${CATEGORY}/${crypto.randomBytes(12).toString("hex")}`;
        item.files = [`${name}.webp`, `${name}-mala.webp`];
        note(item.motif, { status: "started", reason: undefined, files: item.files });
      }
      writeRecord(record);
      await Promise.all(
        ready.map(async (item) => {
          try {
            for (const [name, buffer] of [
              [item.files[0], item.image.buffer],
              [item.files[1], item.image.thumb],
            ]) {
              unwrap(await db.storage.from(BUCKET).upload(name, buffer, { contentType: "image/webp", cacheControl: "31536000", upsert: true }), "upload");
            }
          } catch (error) {
            item.error = error;
          }
        }),
      );
    }
    // One after another, so the order in the admin follows the catalogue.
    for (const { motif, image, files, error } of ready) {
      try {
        if (error) throw error;
        if (!dry) {
          const design = unwrap(await db.rpc("admin_insert_design", rowOf(motif, image, files)), "insert");
          if (design.skipped) {
            skip(motif, "već je u bazi");
            continue;
          }
          note(motif, { status: "imported", design_id: design.id, bytes: image.buffer.length + image.thumb.length, problem: image.problem });
        }
        totals.uvezeno++;
        totals.bajtova += image.buffer.length + image.thumb.length;
        if (image.problem) {
          totals.izuzeci++;
          console.log(`izuzetak ${motif.id}: ${image.problem}`);
        } else totals.bojaPoIzboru++;
      } catch (e) {
        failed(motif, e);
      }
    }
    if (!dry) writeRecord(record);
    if (ready.length && ready.every(({ motif }) => record.items[motif.id]?.status === "failed")) fail("Cela grupa nije uspela, pa se uvoz zaustavlja. Popravite uzrok i pokrenite ponovo.");
    if (start && start % 160 === 0) console.log(`… ${start} od ${chosen.length}`);
  }
  console.log(dry ? "Probni prolaz (ništa nije upisano):" : `Zapis: ${recordPath(args.batch)}`);
  console.log(totals);
  if (totals.neuspelo) process.exitCode = 2;
}

/** Creates the catalogue's collections and subcategories that do not exist yet. Existing ones are left as they are. */
async function ensureCollections(motifs) {
  const existing = unwrap(await db.from("collections").select("slug, label, sort").eq("category", CATEGORY), "read collections");
  const all = unwrap(await db.from("collections").select("sort"), "read collections");
  let sort = Math.max(0, ...all.map((c) => c.sort));
  const subs = await readAll(() => db.from("subcollections").select("collection, slug").eq("category", CATEGORY).order("collection").order("slug"), "read subcategories");
  const groups = new Map();
  for (const m of motifs) {
    if (!groups.has(m.kategorija)) groups.set(m.kategorija, new Set());
    groups.get(m.kategorija).add(m.potkategorija);
  }
  for (const [label, subLabels] of groups) {
    const slug = slugify(label);
    if (!existing.some((c) => c.slug === slug)) {
      const description = `Jednobojni zidni stikeri: ${label.toLocaleLowerCase("sr")}. Boju folije birate sami.`;
      unwrap(await db.from("collections").insert({ category: CATEGORY, slug, label, singular: "Stiker", description, sort: ++sort }), `create ${label}`);
    }
    const missing = [...subLabels].sort((a, b) => a.localeCompare(b, "sr")).map((l, i) => ({ category: CATEGORY, collection: slug, slug: slugify(l), label: l, sort: i + 1 }));
    const rows = missing.filter((s) => !subs.some((x) => x.collection === slug && x.slug === s.slug));
    if (rows.length) unwrap(await db.from("subcollections").insert(rows), `create subcategories of ${label}`);
  }
}

function rowOf(motif, image, files) {
  const url = (name) => `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${name}`;
  return {
    p: {
      category: CATEGORY,
      collection: slugify(motif.kategorija),
      subcollection: slugify(motif.potkategorija),
      slug: slugify(motif.naziv),
      name: motif.naziv,
      alt: motif.alt,
      tags: motif.tagovi,
      synonyms: motif.sinonimi,
      src: url(files[0]),
      storage_path: files[0],
      thumb_src: url(files[1]),
      thumb_path: files[1],
      width: image.width,
      height: image.height,
      color: image.color,
      recolorable: !image.problem,
      image_status: image.problem ? "problem" : "ready",
      image_note: image.problem || "",
    },
    p_source: {
      source_id: motif.id,
      sha256: motif.sha256,
      original_path: motif.original.relativna_putanja,
      other_paths: motif.izvorne_putanje.slice(1).map((p) => path.join(path.basename(path.dirname(p)), path.basename(p))),
      batch: args.batch,
      review: motif.status,
      warnings: warningsOf(motif),
      similar_to: motif.vizuelno_slicni,
      source_info: { format: motif.format, width: motif.sirina, height: motif.visina, bytes: motif.bajtova },
    },
  };
}

// ── Rollback ─────────────────────────────────────────────────────────────────

/** Removes the designs of one batch, except those that are active, ordered, or changed in the admin since. */
async function rollback(batch) {
  const record = readRecord(batch);
  const sources = await readAll(() => db.from("design_sources").select("source_id, design_id, image_replaced_at").eq("batch", batch).order("source_id"), "read batch");
  let removed = 0;
  let kept = 0;
  for (const source of sources) {
    const [design] = source.design_id ? unwrap(await db.from("designs").select("id, active, archived_at, created_at, updated_at").eq("id", source.design_id), "read design") : [];
    const reason = !design ? "već je obrisan" : design.active ? "aktivan je" : source.image_replaced_at || design.archived_at || design.updated_at !== design.created_at ? "menjan je u adminu" : null;
    if (reason) {
      kept++;
      console.log(`ostaje ${source.source_id}: ${reason}`);
      continue;
    }
    if (!args.confirm) {
      removed++;
      continue;
    }
    // The database refuses to delete a design that is in an order.
    const result = unwrap(await db.rpc("admin_delete_design", { p_id: design.id }), "delete");
    if (!result.deleted) {
      kept++;
      console.log(`ostaje ${source.source_id}: nalazi se u porudžbini`);
      continue;
    }
    if (result.files.length) unwrap(await db.storage.from(BUCKET).remove(result.files), "remove files");
    unwrap(await db.from("design_sources").delete().eq("source_id", source.source_id), "remove source"); // it may be imported again
    if (record.items[source.source_id]) record.items[source.source_id] = { status: "rolled back", at: new Date().toISOString() };
    removed++;
  }
  if (args.confirm) writeRecord(record);
  console.log(args.confirm ? `Uklonjeno ${removed}, ostalo ${kept}.` : `Bilo bi uklonjeno ${removed}, ostalo bi ${kept}. Za izvršenje dodajte --confirm.`);
}
