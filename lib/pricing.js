// Authoritative pricing rules and option validation.
//
// This module is the single source of truth for prices. It is imported by the
// configurators (to show live prices), the cart, and the order API (which
// recalculates every price on the server and ignores anything the browser sends).
// It must stay free of server-only imports so it can run in the browser.
//
// Rates and options are taken unchanged from the original configurators.
// Values marked ASSUMPTION did not exist in the original code (it accepted any
// size, including 0) and need confirmation from the business.

import { STICKER_COLORS } from "./colors.js";
import { formatArea, formatRSD } from "./format.js";

export const PRICING = {
  tapete: {
    materials: [
      { id: "klasik", label: "Klasik", pricePerM2: 900 },
      { id: "samolepljive", label: "Samolepljiva", pricePerM2: 1300 },
      { id: "reljefne", label: "Reljefna", pricePerM2: 1650 },
    ],
    installation: { pricePerM2: 600, smallJobBelowM2: 20, smallJobFee: 2000 },
    limits: { width: { min: 50, max: 1500 }, height: { min: 50, max: 600 } }, // ASSUMPTION
    defaults: { material: "klasik", width: 300, height: 240, installation: false },
  },
  "zidni-stikeri": {
    material: "Standardna folija",
    // Fixed sizes, each with a price per piece.
    sizes: [
      { id: "mala", label: "Mala", width: 50, height: 70, price: 1200 },
      { id: "srednja", label: "Srednja", width: 70, height: 100, price: 2100 },
      { id: "velika", label: "Velika", width: 97, height: 137, price: 3600 },
    ],
    colors: STICKER_COLORS,
    // Charged once per visit for all stickers in an order (lib/order-summary.js), never per piece.
    installation: { feePerVisit: 2000 },
    defaults: { size: "srednja" },
  },
  "izrada-nalepnica": {
    pricePerCm2: 0.35, // marked as provisional ("fiktivna") in the original code — confirm
    materials: [
      { id: "bela-mat", label: "Bela mat" },
      { id: "bela-sjaj", label: "Bela sjaj" },
      { id: "providna", label: "Providna" },
    ],
    cuts: [
      { id: "konturno", label: "Konturno opsecanje" },
      { id: "na-meru", label: "Pravougaono, na meru" },
    ],
    packaging: [
      { id: "tabak", label: "Na tabaku", pricePerPiece: 0 },
      { id: "pojedinacno", label: "Pojedinačno", pricePerPiece: 2 },
    ],
    design: [
      { id: "imam", label: "Imam svoj dizajn" },
      { id: "izrada", label: "Potrebna mi je pomoć oko dizajna" },
    ],
    speed: [
      { id: "normalna", label: "Normalna izrada, 7 radnih dana" },
      { id: "hitna", label: "Hitna izrada, 2 radna dana" },
    ],
    quantities: [50, 100, 300, 500, 1000],
    customQuantity: { min: 50, max: 10000 }, // ASSUMPTION: original "Proizvoljna količina" option did nothing
    limits: { width: { min: 1, max: 100 }, height: { min: 1, max: 100 } }, // ASSUMPTION
    defaults: {
      width: 5,
      height: 5,
      material: "bela-mat",
      cut: "konturno",
      packaging: "tabak",
      design: "imam",
      speed: "normalna",
      pieces: 100,
      note: "",
    },
  },
};

// Non-breaking spaces keep a measurement such as "150 × 80 cm" on one line.
const sizeLabel = (w, h) => `${w}\u00a0×\u00a0${h}\u00a0cm`;

// ── Editable amounts ─────────────────────────────────────────────────────────
// The amounts above are the defaults. The admin can override them; overrides are
// stored as { key: amount } (data/database/prices.json on the server) and applied
// in place with applyPriceOverrides, so every function in this module, in the
// browser and on the server, prices with the same numbers. Products, options and
// size limits are not editable; they stay in code.

const DEFAULTS = structuredClone(PRICING);

/** Walks a path such as ["tapete", "materials", { id: "klasik" }, "pricePerM2"] to the object holding the last key. */
const parentOf = (root, path) => path.slice(0, -1).reduce((node, step) => (typeof step === "string" ? node[step] : node.find((e) => e.id === step.id)), root);
const field = (key, group, label, unit, path, decimals = 0) => ({ key, group, label, unit, path, decimals });

/** Every amount the admin may change, in display order. */
export const PRICE_FIELDS = [
  ...DEFAULTS.tapete.materials.map((m) => field(`tapete.${m.id}`, "Tapete", m.label, "RSD/m²", ["tapete", "materials", { id: m.id }, "pricePerM2"])),
  field("tapete.ugradnja", "Tapete", "Ugradnja", "RSD/m²", ["tapete", "installation", "pricePerM2"]),
  field("tapete.izlazak", "Tapete", `Izlazak na teren, ispod ${DEFAULTS.tapete.installation.smallJobBelowM2} m²`, "RSD", ["tapete", "installation", "smallJobFee"]),
  ...DEFAULTS["zidni-stikeri"].sizes.map((z) =>
    // "-kom": price per piece. The keys without it held a price per m² and must not be read as one.
    field(`zidni-stikeri.${z.id}-kom`, "Zidni stikeri", `${z.label}, ${sizeLabel(z.width, z.height)}`, "RSD/kom", ["zidni-stikeri", "sizes", { id: z.id }, "price"]),
  ),
  field("zidni-stikeri.ugradnja", "Zidni stikeri", "Ugradnja, po dolasku", "RSD", ["zidni-stikeri", "installation", "feePerVisit"]),
  field("nalepnice.cm2", "Izrada nalepnica", "Cena po cm²", "RSD/cm²", ["izrada-nalepnica", "pricePerCm2"], 2),
  ...DEFAULTS["izrada-nalepnica"].packaging
    .filter((p) => p.pricePerPiece > 0)
    .map((p) => field(`nalepnice.pakovanje.${p.id}`, "Izrada nalepnica", `Pakovanje: ${p.label.toLowerCase()}`, "RSD/kom", ["izrada-nalepnica", "packaging", { id: p.id }, "pricePerPiece"])),
];

export const defaultPrice = (f) => parentOf(DEFAULTS, f.path)[f.path.at(-1)];
export const currentPrice = (f) => parentOf(PRICING, f.path)[f.path.at(-1)];

const MAX_AMOUNT = 10_000_000;

/**
 * Validates submitted amounts ({ key: number | "0,35" }). Unknown keys are dropped;
 * empty values and values equal to the default are left out, so only real overrides are stored.
 */
export function validatePriceOverrides(input = {}) {
  const values = {};
  const errors = {};
  const source = input && typeof input === "object" ? input : {};
  for (const f of PRICE_FIELDS) {
    const raw = source[f.key];
    if (raw === undefined || raw === null || raw === "") continue;
    const n = typeof raw === "string" ? Number(raw.trim().replace(",", ".")) : raw;
    const scaled = n * 10 ** f.decimals;
    const valid = typeof n === "number" && Number.isFinite(n) && n > 0 && n <= MAX_AMOUNT && Math.abs(Math.round(scaled) - scaled) < 1e-9;
    if (!valid) errors[f.key] = "Neispravna cena";
    else if (n !== defaultPrice(f)) values[f.key] = n;
  }
  return { ok: Object.keys(errors).length === 0, values, errors };
}

/** Sets every editable amount to its override or, without one, back to the default. */
export function applyPriceOverrides(overrides = {}) {
  for (const f of PRICE_FIELDS) {
    const value = overrides?.[f.key];
    parentOf(PRICING, f.path)[f.path.at(-1)] = typeof value === "number" && value > 0 ? value : defaultPrice(f);
  }
}

export const CART_QUANTITY = { min: 1, max: 99 };
export const NOTE_MAX_LENGTH = 500;

const byId = (list, id) => list.find((entry) => entry.id === id);

// Serbian needs the accusative ("unesite širinu") and the nominative ("širina mora biti").
const DIMENSION_LABELS = { širinu: "širina", visinu: "visina" };

/** Parse a whole number of centimetres; returns an error message or the value. */
function readDimension(value, { min, max }, label) {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n)) return { error: `Unesite ${label} u centimetrima.` };
  if (!Number.isInteger(n)) return { error: `${capitalize(label)} unesite u celim centimetrima.` };
  if (n < min || n > max) return { error: `${capitalize(DIMENSION_LABELS[label] || label)} mora biti između ${min} i ${max} cm.` };
  return { value: n };
}

function readChoice(value, list, message) {
  return byId(list, value) ? { value } : { error: message };
}

function readNote(value) {
  if (value == null || value === "") return { value: "" };
  if (typeof value !== "string") return { error: "Napomena nije ispravna." };
  const trimmed = value.trim();
  if (trimmed.length > NOTE_MAX_LENGTH) return { error: `Napomena može imati najviše ${NOTE_MAX_LENGTH} znakova.` };
  return { value: trimmed };
}

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Collects {field: value|error} readers into { ok, options, errors }. */
function collect(readers) {
  const options = {};
  const errors = {};
  for (const [field, result] of Object.entries(readers)) {
    if (result.error) errors[field] = result.error;
    else options[field] = result.value;
  }
  return { ok: Object.keys(errors).length === 0, options, errors };
}

/**
 * Validates and normalises the configuration for a product category.
 * Unknown fields are dropped. Returns { ok, options, errors }.
 */
export function validateOptions(category, raw = {}) {
  const input = raw && typeof raw === "object" ? raw : {};
  const rules = PRICING[category];
  if (!rules) return { ok: false, options: {}, errors: { category: "Nepoznata vrsta proizvoda." } };

  switch (category) {
    case "tapete":
      return collect({
        material: readChoice(input.material, rules.materials, "Izaberite vrstu materijala."),
        width: readDimension(input.width, rules.limits.width, "širinu"),
        height: readDimension(input.height, rules.limits.height, "visinu"),
        installation: { value: input.installation === true },
      });

    case "zidni-stikeri":
      return collect({
        size: readChoice(input.size, rules.sizes, "Izaberite veličinu."),
        // Only single-colour designs can be printed in another colour; the order API checks the design.
        ...(input.color == null || input.color === "" ? {} : { color: readChoice(input.color, rules.colors, "Izaberite boju stikera.") }),
      });

    case "izrada-nalepnica": {
      const pieces = Number(input.pieces);
      const piecesOk =
        Number.isInteger(pieces) &&
        (rules.quantities.includes(pieces) ||
          (pieces >= rules.customQuantity.min && pieces <= rules.customQuantity.max));
      return collect({
        width: readDimension(input.width, rules.limits.width, "širinu"),
        height: readDimension(input.height, rules.limits.height, "visinu"),
        material: readChoice(input.material, rules.materials, "Izaberite materijal."),
        cut: readChoice(input.cut, rules.cuts, "Izaberite vrstu sečenja."),
        packaging: readChoice(input.packaging, rules.packaging, "Izaberite pakovanje."),
        design: readChoice(input.design, rules.design, "Izaberite opciju za dizajn."),
        speed: readChoice(input.speed, rules.speed, "Izaberite brzinu izrade."),
        pieces: piecesOk
          ? { value: pieces }
          : {
              error: `Količina mora biti ceo broj između ${rules.customQuantity.min} i ${rules.customQuantity.max}.`,
            },
        note: readNote(input.note),
      });
    }
    default:
      return { ok: false, options: {}, errors: { category: "Nepoznata vrsta proizvoda." } };
  }
}

/** Wall sticker: the chosen fixed size, or null. */
export const stickerSize = (options) => byId(PRICING["zidni-stikeri"].sizes, options?.size) || null;

/**
 * Calculates the price of ONE configured item from already validated options.
 * Returns { total, lines: [{ label, amount, kind? }] } — total equals the sum of lines.
 * kind "installation" marks the wallpaper installation, so summaries can show it apart.
 */
export function calculatePrice(category, options) {
  const rules = PRICING[category];
  const lines = [];

  switch (category) {
    case "tapete": {
      const material = byId(rules.materials, options.material);
      const area = (options.width * options.height) / 10000;
      lines.push({ label: `${material.label}, ${formatArea(area)} × ${formatRSD(material.pricePerM2)}/m²`, amount: Math.round(area * material.pricePerM2) });
      if (options.installation) {
        const { pricePerM2, smallJobBelowM2, smallJobFee } = rules.installation;
        lines.push({ kind: "installation", label: `Ugradnja, ${formatArea(area)} × ${formatRSD(pricePerM2)}/m²`, amount: Math.round(area * pricePerM2) });
        if (area < smallJobBelowM2) lines.push({ kind: "installation", label: `Izlazak na teren, za površinu manju od ${smallJobBelowM2} m²`, amount: smallJobFee });
      }
      break;
    }
    case "zidni-stikeri": {
      const size = byId(rules.sizes, options.size);
      lines.push({ label: `${size.label}, ${sizeLabel(size.width, size.height)}`, amount: size.price });
      break;
    }
    case "izrada-nalepnica": {
      const areaCm2 = options.width * options.height;
      lines.push({
        label: `${options.pieces} kom × ${areaCm2} cm² × ${String(rules.pricePerCm2).replace(".", ",")} RSD/cm²`,
        amount: Math.round(areaCm2 * rules.pricePerCm2 * options.pieces),
      });
      const packaging = byId(rules.packaging, options.packaging);
      if (packaging.pricePerPiece > 0) {
        lines.push({ label: `Pojedinačno pakovanje, ${options.pieces} × ${formatRSD(packaging.pricePerPiece)}`, amount: packaging.pricePerPiece * options.pieces });
      }
      break;
    }
    default:
      throw new Error(`Unknown category: ${category}`);
  }

  return { total: lines.reduce((sum, l) => sum + l.amount, 0), lines };
}

/** Human-readable configuration lines for the cart, checkout and order e-mail. */
export function describeOptions(category, options) {
  const rules = PRICING[category];
  switch (category) {
    case "tapete":
      return [
        ["Materijal", byId(rules.materials, options.material).label],
        ["Dimenzije zida", sizeLabel(options.width, options.height)],
        ["Površina", formatArea((options.width * options.height) / 10000)],
        ["Ugradnja", options.installation ? "Da" : "Ne"],
      ];
    case "zidni-stikeri": {
      const size = byId(rules.sizes, options.size);
      return [
        ["Folija", rules.material],
        ["Veličina", `${size.label}, ${sizeLabel(size.width, size.height)}`],
        ...(options.color ? [["Boja stikera", byId(rules.colors, options.color).label]] : []),
      ];
    }
    case "izrada-nalepnica":
      return [
        ["Dimenzije nalepnice", sizeLabel(options.width, options.height)],
        ["Količina", `${options.pieces} kom`],
        ["Materijal", byId(rules.materials, options.material).label],
        ["Sečenje", byId(rules.cuts, options.cut).label],
        ["Pakovanje", byId(rules.packaging, options.packaging).label],
        ["Dizajn", byId(rules.design, options.design).label],
        ["Izrada", byId(rules.speed, options.speed).label],
        ...(options.note ? [["Napomena", options.note]] : []),
      ];
    default:
      return [];
  }
}

/** The same options on one line: "Klasik · 300 × 240 cm · 7,20 m² · Ugradnja: ne". Values unclear on their own keep their label. */
export const optionsLine = (details) =>
  details.map(([label, value]) => (value === "Da" || value === "Ne" || label === "Boja stikera" ? `${label}: ${value.toLowerCase()}` : value)).join(" · ");

/** Short price teaser for listings, derived from the rules above ("od 900 RSD/m²"). */
export function priceTeaser(category) {
  const rules = PRICING[category];
  switch (category) {
    case "tapete":
      return `od ${formatRSD(Math.min(...rules.materials.map((m) => m.pricePerM2)))}/m²`;
    case "zidni-stikeri":
      return `od ${formatRSD(Math.min(...rules.sizes.map((z) => z.price)))}`;
    case "izrada-nalepnica":
      return `${String(rules.pricePerCm2).replace(".", ",")} RSD po cm²`;
    default:
      return "";
  }
}

/** Stable key so identical configurations merge into one cart line. */
export function configurationKey(category, ref, options) {
  const sorted = Object.keys(options)
    .sort()
    .map((k) => `${k}=${options[k]}`)
    .join("&");
  return `${category}|${ref || ""}|${sorted}`;
}
