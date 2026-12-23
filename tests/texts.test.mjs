import { test } from "node:test";
import assert from "node:assert/strict";
import { CATEGORIES } from "../lib/catalog.js";
import { metaDescription } from "../lib/format.js";
import { describeOptions, optionsLine } from "../lib/pricing.js";

test("meta descriptions keep whole sentences and never cut a word", () => {
  assert.equal(metaDescription("Prva.", "Druga."), "Prva. Druga.");
  assert.equal(metaDescription("", "Druga."), "Druga.");
  assert.equal(metaDescription("Prva.", "x".repeat(160), "Treća."), "Prva. Treća.");
  const long = metaDescription("reč ".repeat(60));
  assert.ok(long.length <= 161 && long.endsWith("reč…"));
  for (const c of CATEGORIES) assert.ok(c.metaDescription.length <= 160 && c.metaDescription.endsWith("."));
});

test("the options line names installation and sticker colour", () => {
  const line = (category, options) => optionsLine(describeOptions(category, options));
  assert.match(line("tapete", { material: "klasik", width: 300, height: 240, installation: false }), /^Klasik · .* · Ugradnja: ne$/);
  assert.match(line("zidni-stikeri", { size: "mala", color: "crna" }), /Boja stikera: crna$/);
});
