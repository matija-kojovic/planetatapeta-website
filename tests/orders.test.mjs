import { test } from "node:test";
import assert from "node:assert/strict";
import { buildOrder, toQuote } from "../lib/orders.js";
import { orderConfirmation, orderEmail } from "../lib/mail.js";
import { setSiteData } from "../lib/db.js";
import { confirmationKey, priceSummary } from "../lib/order-summary.js";
import { applyPriceOverrides } from "../lib/pricing.js";

const sticker = (size, quantity = 1, n = 1) => ({ category: "zidni-stikeri", designId: `zidni-stikeri/soba/stiker-za-sobu-0${n}`, options: { size, color: "crna" }, quantity });
const wallpaper = (installation, quantity = 1, width = 300) => ({ category: "tapete", designId: "tapete/cvetne/cvetna-tapeta-09", options: { material: "klasik", width, height: 240, installation }, quantity });
const CUSTOMER = { ime_prezime: "Test Kupac", email: "test@example.com", telefon: "060000000", adresa: "Testna 1", grad: "Beograd", postanski_broj: "11000", napomena: "" };
const order = (items, stickerInstallation, delivery) => {
  const result = buildOrder({ items, stickerInstallation }, delivery);
  assert.ok(result.ok, JSON.stringify(result.errors));
  return result;
};
const rows = (o) => priceSummary(o).rows.map((r) => [r.label, r.amount]);

test("sticker installation is charged once, whatever the number of items and pieces", () => {
  assert.equal(order([sticker("srednja")]).total, 2100);
  assert.equal(order([sticker("srednja")], { place: "beograd" }).total, 4100);
  const many = order([sticker("srednja", 2), sticker("velika", 1, 2), sticker("mala", 1, 3)], { place: "beograd" });
  assert.equal(many.total, 9000 + 2000);
  assert.equal(many.services.length, 1);
  assert.equal(order([sticker("mala", 99)], { place: "beograd" }).total, 99 * 1200 + 2000);
});

test("outside Belgrade the known sum excludes travel and is not called final", () => {
  const { summary, total } = toQuote(order([sticker("srednja")], { place: "van-beograda" }));
  assert.equal(total, 4100);
  assert.equal(summary.totalLabel, "Poznati zbir");
  assert.equal(summary.totalSuffix, "+ putni troškovi po dogovoru");
  assert.ok(summary.rows.every((r) => r.amount > 0), "unknown travel costs are never a 0 RSD row");
  assert.equal(toQuote(order([sticker("srednja")], { place: "beograd" })).summary.totalLabel, "Ukupno");
});

test("mixed cart: wallpaper and sticker installation are separate and independent", () => {
  const small = order([wallpaper(true), sticker("srednja", 2)], { place: "beograd" });
  assert.equal(small.total, 6480 + 4320 + 2000 + 4200 + 2000);
  assert.deepEqual(rows(small), [["Proizvodi bez ugradnje", 6480 + 4200], ["Ugradnja tapeta", 6320], ["Ugradnja stikera — jedan dolazak", 2000]]);
  // 24 m²: no call-out fee for the wallpaper, the sticker fee stays.
  assert.equal(order([wallpaper(true, 1, 1000), sticker("mala")], { place: "beograd" }).total, 21600 + 14400 + 1200 + 2000);
  // Either installation without the other.
  assert.deepEqual(rows(order([wallpaper(true), sticker("mala")])), [["Proizvodi bez ugradnje", 7680], ["Ugradnja tapeta", 6320]]);
  assert.deepEqual(rows(order([wallpaper(false), sticker("mala")], { place: "beograd" })), [["Proizvodi", 7680], ["Ugradnja stikera — jedan dolazak", 2000]]);
  // The existing wallpaper calculation is unchanged, its quantity included.
  assert.equal(order([wallpaper(true, 2)]).total, 2 * 12800);
  const outside = priceSummary(order([wallpaper(true), sticker("mala")], { place: "van-beograda" }));
  assert.equal(outside.totalSuffix, "+ putni troškovi po dogovoru");
});

test("without stickers there is no sticker installation, even if the browser asks for it", () => {
  assert.deepEqual(order([wallpaper(true)], { place: "beograd" }, CUSTOMER).services, []);
});

test("place and installation address are validated on the server", () => {
  assert.deepEqual(Object.keys(order([sticker("mala")], { place: "mars" }, CUSTOMER).serviceErrors), ["ugradnja_mesto"]);
  assert.deepEqual(Object.keys(order([sticker("mala")], { place: "beograd", sameAddress: false }, CUSTOMER).serviceErrors).sort(), ["ugradnja_adresa", "ugradnja_grad"]);
  assert.deepEqual(order([sticker("mala")], { place: "beograd", sameAddress: true }, CUSTOMER).services[0].address, { sameAsDelivery: true, adresa: "Testna 1", grad: "Beograd", postanski_broj: "11000" });
  const other = order([sticker("mala")], { place: "van-beograda", sameAddress: false, ugradnja_adresa: "Druga 2", ugradnja_grad: "Novi Sad", amount: 1 }, CUSTOMER);
  assert.deepEqual(other.services[0].address, { sameAsDelivery: false, adresa: "Druga 2", grad: "Novi Sad", postanski_broj: "" });
  assert.equal(other.services[0].amount, 2000);
});

test("the confirmation differs when a price, the fee or a service changes, and only then", () => {
  const items = [sticker("srednja")];
  const seen = toQuote(order(items, { place: "beograd" })).confirmation;
  assert.equal(confirmationKey(order(items, { place: "beograd", sameAddress: true }, CUSTOMER)), seen);
  assert.notEqual(confirmationKey(order(items)), seen);
  assert.notEqual(confirmationKey(order(items, { place: "van-beograda" })), seen, "same sum, different service");
  try {
    applyPriceOverrides({ "zidni-stikeri.srednja-kom": 2200 });
    assert.notEqual(confirmationKey(order(items, { place: "beograd" })), seen);
    applyPriceOverrides({ "zidni-stikeri.srednja-kom": 2200, "zidni-stikeri.ugradnja": 1900 });
    assert.equal(order(items, { place: "beograd" }).total, 4100);
    assert.notEqual(confirmationKey(order(items, { place: "beograd" })), seen, "same sum, different amounts");
  } finally {
    applyPriceOverrides({});
  }
});

test("orders saved before this change keep their own total and stay readable", () => {
  const old = {
    id: "PS-1",
    customer: CUSTOMER,
    items: [{ name: "Stiker", categoryLabel: "Zidni stikeri", details: [["Veličina", "Srednja"]], priceLines: [{ label: "Srednja, 0,70 m² × 3.100 RSD/m²", amount: 2170 }], unitPrice: 2170, quantity: 1, lineTotal: 2170 }],
    total: 2170,
  };
  assert.deepEqual(priceSummary(old), { rows: [], total: 2170, totalLabel: "Ukupno", totalSuffix: "", travelNote: "" });
  assert.match(orderConfirmation(old).html, /Ukupno: 2\.170 RSD/);
  assert.doesNotMatch(orderEmail(old).html, /Ugradnja stikera/);
  assert.doesNotThrow(() => priceSummary({ total: 500, items: [{ title: "Stara stavka", configuration: {}, quantity: 1 }] }));
});

test("both e-mails show the service, its address and the known sum", () => {
  const o = { id: "PS-2", customer: CUSTOMER, ...order([wallpaper(true), sticker("mala", 3)], { place: "van-beograda", sameAddress: false, ugradnja_adresa: "<b>Druga</b> 2", ugradnja_grad: "Novi Sad" }, CUSTOMER) };
  for (const { html } of [orderEmail(o), orderConfirmation(o)]) {
    for (const text of ["Ugradnja tapeta", "Ugradnja stikera — jedan dolazak", "Van Beograda", "&lt;b&gt;Druga&lt;/b&gt; 2, Novi Sad", "Po dogovoru, nisu u zbiru", "Poznati zbir: 18.400 RSD", "+ putni troškovi po dogovoru"]) assert.ok(html.includes(text), text);
    assert.doesNotMatch(html, /(^|\D)0 RSD/);
  }
});

test("a fixed-price product counts as a sticker by its category, decided on the server", () => {
  const product = (id) => ({ category: "proizvod", productId: id, productCategory: "zidni-stikeri", quantity: 2 });
  setSiteData({ products: [{ id: "p-stiker", title: "Gotov stiker", category: "zidni-stikeri", price: 1500 }, { id: "p-tapeta", title: "Gotova tapeta", category: "tapete", price: 1500 }] });
  try {
    assert.equal(order([product("p-stiker")], { place: "beograd" }).total, 3000 + 2000);
    assert.equal(order([product("p-stiker"), sticker("mala")], { place: "beograd" }).total, 3000 + 1200 + 2000);
    assert.deepEqual(order([product("p-tapeta")], { place: "beograd" }).services, []);
  } finally {
    setSiteData({});
  }
});
