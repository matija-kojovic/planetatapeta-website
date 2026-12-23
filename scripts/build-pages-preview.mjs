// Builds a static preview of the storefront for GitHub Pages and, with --publish,
// pushes it to the gh-pages branch of the public preview repository, which holds
// only the built site (GitHub Pages is not available for this private repository). Preview only: there is no server on Pages, so
// orders and contact messages are not sent and the admin is left out.
//
// The app is not changed: the project is copied to .pages-build/, the server-only
// parts are removed from the copy, and the static site is written to
// .pages-build/out. Every page is marked noindex.
//
// Run: npm run pages:preview             (build only)
//      npm run pages:preview -- --publish (build and push to gh-pages)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const DIR = path.join(ROOT, ".pages-build");
const OUT = path.join(DIR, "out");
const BASE = process.env.PAGES_BASE_PATH ?? "/planetatapeta-preview";
const REMOTE = process.env.PAGES_REMOTE ?? "https://github.com/matija-kojovic/planetatapeta-preview.git";
const SITE = process.env.PAGES_SITE_URL ?? `https://matija-kojovic.github.io${BASE}`;
const publish = process.argv.includes("--publish");

const SKIP = new Set(["node_modules", ".next", ".git", ".pages-build", ".claude", "out"]);
const PRIVATE = [/^\.env/, /^data\/database\/orders\.json$/, /^data\/database\/prices\.json$/, /^data\/uploads/];
const SERVER_ONLY = ["app/api", "app/admin", "app/uploads", "app/(shop)/product", "app/sitemap.js", "app/robots.js", "proxy.js"];

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: "inherit", ...opts });
const edit = (file, from, to) => {
  const p = path.join(DIR, file);
  const text = fs.readFileSync(p, "utf-8");
  if (!text.includes(from)) throw new Error(`Preview patch no longer applies to ${file}`);
  fs.writeFileSync(p, text.replace(from, to));
};

// 1. Copy the project, without dependencies, build output, secrets or customer data.
fs.rmSync(DIR, { recursive: true, force: true });
fs.mkdirSync(DIR);
const keep = (src) => !PRIVATE.some((re) => re.test(path.relative(ROOT, src).split(path.sep).join("/")));
for (const entry of fs.readdirSync(ROOT)) {
  if (SKIP.has(entry)) continue;
  fs.cpSync(path.join(ROOT, entry), path.join(DIR, entry), { recursive: true, filter: keep });
}
fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(DIR, "node_modules"), "dir");
for (const p of SERVER_ONLY) fs.rmSync(path.join(DIR, p), { recursive: true, force: true });

// 2. Static export under the Pages path. Pages cannot resize images, so every
//    next/image import in the copy is pointed at a wrapper that serves the
//    original files (unoptimized) under the path.
fs.writeFileSync(
  path.join(DIR, "next.config.mjs"),
  `export default {
  output: "export",
  basePath: ${JSON.stringify(BASE)},
  trailingSlash: true,
  images: { unoptimized: true },
  turbopack: { root: ${JSON.stringify(ROOT)} },
};
`,
);
fs.writeFileSync(
  path.join(DIR, "pages-image.js"),
  `import NextImage from "next/image";

export default function PagesImage({ src, ...props }) {
  const url = typeof src === "string" && src.startsWith("/") ? ${JSON.stringify(BASE)} + src : src;
  return <NextImage {...props} src={url} unoptimized />;
}
`,
);
const sources = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(path.join(dir, e.name)) : e.name.endsWith(".js") ? [path.join(dir, e.name)] : []));
for (const file of [...sources(path.join(DIR, "app")), ...sources(path.join(DIR, "components"))]) {
  const text = fs.readFileSync(file, "utf-8");
  if (text.includes('from "next/image"')) fs.writeFileSync(file, text.replaceAll('from "next/image"', 'from "@/pages-image"'));
}

// 3. There is no server on Pages: answer the checkout and contact calls in the
//    browser with the same pricing rules. Nothing is sent anywhere.
fs.writeFileSync(
  path.join(DIR, "preview-api.js"),
  `"use client";

import { getCategory, getJsonDesign as getDesign, searchJsonDesigns } from "@/lib/catalog";
import { PAGE_SIZE, searchWords } from "@/lib/search";
import { STICKER_CATEGORY, confirmationKey, priceSummary, stickerInstallationService } from "@/lib/order-summary";
import { CART_QUANTITY, PRICING, calculatePrice, describeOptions, validateOptions } from "@/lib/pricing";

function quote({ items, stickerInstallation }) {
  const out = [];
  const errors = [];
  (Array.isArray(items) ? items : []).forEach((raw, index) => {
    const category = getCategory(raw?.category);
    const design = raw?.designId ? getDesign(raw.designId) : null;
    const quantity = Number(raw?.quantity);
    const { ok, options } = category ? validateOptions(category.slug, raw.options) : { ok: false };
    if (!ok || (category.hasDesigns && !design) || !Number.isInteger(quantity) || quantity < CART_QUANTITY.min || quantity > CART_QUANTITY.max) {
      errors.push({ index, message: "Neispravna stavka." });
      return;
    }
    const { total: unitPrice, lines: priceLines } = calculatePrice(category.slug, options);
    out.push({ category: category.slug, designId: design?.id, priceLines, name: design ? design.name : category.label, categoryLabel: category.label, details: describeOptions(category.slug, options), unitPrice, quantity, lineTotal: unitPrice * quantity });
  });
  if (!out.length && !errors.length) errors.push({ index: -1, message: "Korpa je prazna." });
  const services = stickerInstallation && out.some((i) => i.category === STICKER_CATEGORY) ? [stickerInstallationService(stickerInstallation.place)] : [];
  const order = { items: out, services, total: [...out.map((i) => i.lineTotal), ...services.map((s) => s.amount)].reduce((sum, n) => sum + n, 0) };
  return { ...order, ok: errors.length === 0, errors, summary: priceSummary(order), confirmation: confirmationKey(order), stickerInstallationFee: PRICING[STICKER_CATEGORY].installation.feePerVisit };
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

if (typeof window !== "undefined" && !window.__previewApi) {
  window.__previewApi = true;
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url, location.href).pathname;
    const body = () => {
      try {
        return JSON.parse(init.body || "{}");
      } catch {
        return {};
      }
    };
    if (url.endsWith("/api/orders/quote")) return json(quote(body()));
    if (url.endsWith("/api/orders")) {
      const q = quote(body());
      if (!q.ok) return json({ error: q.errors[0].message }, 400);
      return json({ order: { id: "PREGLED-" + Math.floor(100000 + Math.random() * 900000), total: q.total, summary: q.summary, createdAt: new Date().toISOString() } }, 201);
    }
    if (url.endsWith("/api/catalog")) {
      const p = new URL(typeof input === "string" ? input : input.url, location.href).searchParams;
      const offset = Number(p.get("od")) || 0;
      const { items, total } = searchJsonDesigns({ category: p.get("vrsta"), collection: p.get("kolekcija"), words: searchWords(p.get("q")), offset, limit: PAGE_SIZE });
      return json({ items, total, more: offset + items.length < total });
    }
    if (url.endsWith("/api/contact")) return json({ ok: true });
    return realFetch(input, init);
  };
}

export default function PreviewApi() {
  return null;
}
`,
);
edit("app/layout.js", 'import "./globals.css";', 'import PreviewApi from "@/preview-api";\nimport "./globals.css";');
edit("app/layout.js", "<body>", "<body>\n        <PreviewApi />");

// Pages has no query parameters on the server: lists start with the first group, and the browser loads the rest.
for (const [file, params] of [
  ["app/(shop)/[category]/page.js", "ALL.map((c) => ({ category: c.slug }))"],
  ["app/(shop)/[category]/[collection]/page.js", "ALL.flatMap((c) => collectionsOf(c.slug).map((col) => ({ category: c.slug, collection: col.slug })))"],
]) {
  const p = path.join(DIR, file);
  const text = fs.readFileSync(p, "utf-8").replaceAll("await searchParams", "{}");
  fs.writeFileSync(p, `import { CATEGORIES as ALL, getCollections as collectionsOf } from "@/lib/catalog";\n${text}\nexport const generateStaticParams = async () => ${params};\n`);
}

// The live site builds the other design pages on their first visit; here all of them must exist.
edit("app/(shop)/[category]/[collection]/[design]/page.js", "(await featuredDesigns())", "JSON_DESIGNS");
edit("app/(shop)/[category]/[collection]/[design]/page.js", "import { getCollection }", "import { JSON_DESIGNS, getCollection }");

// 4. Keep the preview out of search engines and say what does not work.
edit("app/layout.js", "formatDetection: { telephone: false },", "formatDetection: { telephone: false },\n    robots: { index: false, follow: false },");
const contentFile = path.join(DIR, "data/database/content.json");
const content = JSON.parse(fs.readFileSync(contentFile, "utf-8"));
content.header = { ...content.header, announcement: "Pregled dizajna: porudžbine i poruke se odavde ne šalju." };
fs.writeFileSync(contentFile, JSON.stringify(content, null, 2));

// 5. Build.
// PAGES_WEBPACK=1 builds with webpack, e.g. where Google Fonts must be mocked (NEXT_FONT_GOOGLE_MOCKED_RESPONSES).
run("npx", ["next", "build", ...(process.env.PAGES_WEBPACK ? ["--webpack"] : [])], { cwd: DIR, env: { ...process.env, NEXT_PUBLIC_SITE_URL: SITE } });
fs.writeFileSync(path.join(OUT, ".nojekyll"), "");
console.log(`\nStatic preview written to ${path.relative(ROOT, OUT)}/ (${SITE}/)`);

// 6. Publish: a new commit on top of gh-pages (a normal push, never a force-push).
if (publish) {
  const source = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT, encoding: "utf-8" }).trim();
  const git = (...args) => run("git", args, { cwd: OUT });
  git("init", "-q", "-b", "gh-pages");
  git("remote", "add", "origin", REMOTE);
  try {
    git("fetch", "-q", "--depth", "1", "origin", "gh-pages");
    git("reset", "-q", "--soft", "FETCH_HEAD");
  } catch {
    console.log("No gh-pages branch yet; it will be created.");
  }
  git("add", "-A");
  git("commit", "-q", "-m", `Storefront preview from ${source}`);
  git("push", "origin", "gh-pages");
}
