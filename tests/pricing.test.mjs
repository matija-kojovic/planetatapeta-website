import { test } from "node:test";
import assert from "node:assert/strict";
import { calculatePrice, validateOptions, PRICING, configurationKey, PRICE_FIELDS, applyPriceOverrides, validatePriceOverrides, defaultPrice } from "../lib/pricing.js";

const price = (category, raw) => {
  const { ok, options, errors } = validateOptions(category, raw);
  assert.ok(ok, `expected valid options, got ${JSON.stringify(errors)}`);
  return calculatePrice(category, options);
};

test("wallpaper: area × material rate, matching the original configurator", () => {
  // 300 × 240 cm = 7.2 m² × 900 RSD
  assert.equal(price("tapete", { material: "klasik", width: 300, height: 240 }).total, 6480);
  assert.equal(price("tapete", { material: "samolepljive", width: 300, height: 240 }).total, 9360);
  assert.equal(price("tapete", { material: "reljefne", width: 300, height: 240 }).total, 11880);
});

test("wallpaper: installation adds 600 RSD/m² and a 2.000 RSD call-out fee below 20 m²", () => {
  const small = price("tapete", { material: "klasik", width: 300, height: 240, installation: true });
  assert.equal(small.total, 6480 + 4320 + 2000);
  assert.equal(small.lines.length, 3);

  const large = price("tapete", { material: "klasik", width: 1000, height: 250, installation: true }); // 25 m²
  assert.equal(large.total, 22500 + 15000);
});

test("wall stickers: three fixed sizes, each with its own price", () => {
  assert.equal(price("zidni-stikeri", { size: "mala" }).total, 1200);
  assert.equal(price("zidni-stikeri", { size: "srednja" }).total, 2100);
  assert.equal(price("zidni-stikeri", { size: "velika" }).total, 3600);
  assert.equal(price("zidni-stikeri", { size: "mala", color: "crvena" }).total, 1200);
  const { lines } = price("zidni-stikeri", { size: "srednja" });
  assert.match(lines[0].label, /70\s×\s100\scm/);
  assert.doesNotMatch(lines[0].label, /m²/);
});

test("wall stickers: unknown sizes and colours are rejected, dimensions are ignored", () => {
  assert.equal(validateOptions("zidni-stikeri", { size: "ogromna" }).ok, false);
  assert.equal(validateOptions("zidni-stikeri", { size: "mala", color: "neonska" }).ok, false);
  assert.deepEqual(validateOptions("zidni-stikeri", { size: "mala", width: 5000, height: 100 }).options, { size: "mala" });
});

test("sticker printing", () => {
  const stickers = price("izrada-nalepnica", {
    ...PRICING["izrada-nalepnica"].defaults,
    width: 2,
    height: 2,
    pieces: 50,
    packaging: "pojedinacno",
  });
  assert.equal(stickers.total, 70 + 100); // 4 cm² × 0.35 × 50 + 2 RSD × 50
});

test("rejects zero, negative, fractional, huge and non-numeric dimensions", () => {
  for (const width of [0, -10, 12.5, 99999, "abc", null, undefined, Infinity]) {
    const result = validateOptions("tapete", { material: "klasik", width, height: 240 });
    assert.equal(result.ok, false, `width ${width} should be rejected`);
    assert.ok(result.errors.width);
  }
});

test("rejects unknown materials and quantities", () => {
  assert.equal(validateOptions("tapete", { material: "zlato", width: 300, height: 240 }).ok, false);
  assert.equal(validateOptions("slike-na-platnu", { layout: "1", size: "small", edge: "mirror" }).ok, false);
  assert.equal(validateOptions("izrada-nalepnica", { ...PRICING["izrada-nalepnica"].defaults, pieces: 7 }).ok, false);
});

test("drops fields the client should not control, such as price", () => {
  const { options } = validateOptions("tapete", { material: "klasik", width: 300, height: 240, price: 1, total: 1 });
  assert.deepEqual(Object.keys(options).sort(), ["height", "installation", "material", "width"]);
});

test("totals always equal the sum of the displayed lines", () => {
  const { total, lines } = price("tapete", { material: "samolepljive", width: 333, height: 257, installation: true });
  assert.equal(total, lines.reduce((s, l) => s + l.amount, 0));
});

test("identical configurations produce the same cart key regardless of field order", () => {
  assert.equal(
    configurationKey("tapete", "d1", { width: 1, height: 2, material: "klasik" }),
    configurationKey("tapete", "d1", { material: "klasik", height: 2, width: 1 })
  );
});

test("admin price overrides change what is charged, and clearing them restores the defaults", () => {
  const options = validateOptions("tapete", { material: "klasik", width: 300, height: 240, installation: false }).options;
  assert.equal(calculatePrice("tapete", options).total, 6480);
  try {
    applyPriceOverrides({ "tapete.klasik": 800, "nalepnice.cm2": 0.4 });
    assert.equal(PRICING.tapete.materials[0].pricePerM2, 800);
    assert.equal(calculatePrice("tapete", options).total, 5760); // 7.2 m² × 800
    assert.equal(PRICING["izrada-nalepnica"].pricePerCm2, 0.4);
  } finally {
    applyPriceOverrides({});
  }
  assert.equal(calculatePrice("tapete", options).total, 6480);
  assert.ok(PRICE_FIELDS.every((f) => typeof defaultPrice(f) === "number" && defaultPrice(f) > 0));
});

test("price overrides accept positive whole dinars (decimals only per cm²) and keep only real changes", () => {
  const { ok, values, errors } = validatePriceOverrides({
    "tapete.klasik": "900", // same as default: not stored
    "tapete.reljefne": "1200",
    "nalepnice.cm2": "0,38",
    "zidni-stikeri.mala-kom": "12.5",
    "zidni-stikeri.velika": 2750, // retired key: held a price per m²
    "tapete.ugradnja": -1,
    "unknown.key": 5,
  });
  assert.equal(ok, false);
  assert.deepEqual(values, { "tapete.reljefne": 1200, "nalepnice.cm2": 0.38 });
  assert.deepEqual(Object.keys(errors).sort(), ["tapete.ugradnja", "zidni-stikeri.mala-kom"]);
});
