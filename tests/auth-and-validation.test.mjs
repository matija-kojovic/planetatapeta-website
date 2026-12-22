import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { SESSION_COOKIE, SESSION_MAX_AGE, createAuthClient, getAdmin, isAdminConfigured, requireAdmin } from "../lib/auth.js";
import { validateCustomer, validateContent, validateProduct } from "../lib/validation.js";
import { escapeHtml } from "../lib/security.js";

// A stand-in for Supabase Auth: two accounts, one with the admin role.
const PASSWORD = "test-password-123";
const users = {};
let requests = 0;
let expiresIn = 3600;
const session = (user) => ({ access_token: `token.${user.email}.x`, refresh_token: `refresh.${user.email}`, token_type: "bearer", expires_in: expiresIn, expires_at: Math.floor(Date.now() / 1000) + expiresIn, user });
const server = createServer(async (request, response) => {
  requests += 1;
  const send = (status, body) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  let raw = "";
  for await (const chunk of request) raw += chunk;
  const url = new URL(request.url, "http://localhost");
  if (url.pathname === "/auth/v1/token") {
    const body = JSON.parse(raw);
    const refresh = url.searchParams.get("grant_type") === "refresh_token";
    const user = users[refresh ? body.refresh_token.replace("refresh.", "") : body.email];
    if (!user || (!refresh && body.password !== PASSWORD)) return send(400, { code: "invalid_credentials", msg: "Invalid login credentials" });
    if (refresh) expiresIn = 3600;
    return send(200, session(user));
  }
  if (url.pathname === "/auth/v1/user") {
    const user = users[(request.headers.authorization || "").replace(/^Bearer token\.|\.x$/g, "")];
    return user ? send(200, user) : send(403, { code: "user_not_found", msg: "User not found" });
  }
  return send(404, {});
});

before(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
});
after(() => server.close());

beforeEach(() => {
  process.env.SUPABASE_URL = `http://127.0.0.1:${server.address().port}`;
  process.env.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
  users["admin@test.rs"] = { id: "1", aud: "authenticated", email: "admin@test.rs", app_metadata: { role: "admin" }, user_metadata: {} };
  users["kupac@test.rs"] = { id: "2", aud: "authenticated", email: "kupac@test.rs", app_metadata: {}, user_metadata: { role: "admin" } };
  requests = 0;
  expiresIn = 3600;
});

function cookieStore() {
  const jar = new Map();
  const written = [];
  return {
    written,
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    setAll: (list) => {
      for (const item of list) {
        written.push(item);
        if (item.options.maxAge === 0) jar.delete(item.name);
        else jar.set(item.name, item.value);
      }
    },
    put: (name, value) => jar.set(name, value),
  };
}

async function signedIn(email) {
  const store = cookieStore();
  const { error } = await createAuthClient(store).auth.signInWithPassword({ email, password: PASSWORD });
  assert.equal(error, null);
  return store;
}

const fakeRequest = ({ method = "GET", origin, host = "localhost:3000" } = {}) => ({
  method,
  headers: new Headers({ host, ...(origin ? { origin } : {}) }),
});

test("admin stays locked when Supabase is not configured", async () => {
  const store = await signedIn("admin@test.rs");
  delete process.env.SUPABASE_PUBLISHABLE_KEY;
  assert.equal(isAdminConfigured(), false);
  assert.equal(await getAdmin(store), null);
});

test("only an account with the admin role in app_metadata is an admin", async () => {
  assert.equal((await getAdmin(await signedIn("admin@test.rs"))).email, "admin@test.rs");
  // user_metadata can be edited by the user, so a role there must not count.
  assert.equal(await getAdmin(await signedIn("kupac@test.rs")), null);
});

test("signed-out and forged sessions are rejected", async () => {
  assert.equal(await getAdmin(cookieStore()), null);
  assert.equal(requests, 0);
  const garbage = cookieStore();
  garbage.put(SESSION_COOKIE, "v1.9999999999.forged");
  assert.equal(await getAdmin(garbage), null);
  const forged = cookieStore();
  const fake = { ...session(users["admin@test.rs"]), access_token: "token.nobody@test.rs.x" };
  forged.put(SESSION_COOKIE, `base64-${Buffer.from(JSON.stringify(fake)).toString("base64url")}`);
  assert.equal(await getAdmin(forged), null);
});

test("removing the role or the account ends access at once", async () => {
  const store = await signedIn("admin@test.rs");
  users["admin@test.rs"].app_metadata = {};
  assert.equal(await getAdmin(store), null);
  const other = await signedIn("admin@test.rs");
  delete users["admin@test.rs"];
  assert.equal(await getAdmin(other), null);
});

test("admin stays locked when Supabase cannot be reached", async () => {
  const store = await signedIn("admin@test.rs");
  process.env.SUPABASE_URL = "http://127.0.0.1:1";
  assert.equal(await getAdmin(store), null);
});

test("session cookies are HttpOnly, strict and short-lived, and expired tokens are refreshed", async () => {
  expiresIn = 1;
  const store = await signedIn("admin@test.rs");
  const before = store.written.length;
  assert.ok(before > 0);
  assert.ok(await getAdmin(store));
  assert.ok(store.written.length > before, "refreshed tokens are written back");
  for (const { name, options } of store.written) {
    assert.ok(name.startsWith(SESSION_COOKIE));
    assert.equal(options.httpOnly, true);
    assert.equal(options.sameSite, "strict");
    assert.ok(options.maxAge <= SESSION_MAX_AGE);
  }
});

test("requireAdmin blocks anonymous reads and cross-site writes", async () => {
  assert.equal((await requireAdmin(fakeRequest(), cookieStore())).status, 401);
  assert.equal((await requireAdmin(fakeRequest(), await signedIn("kupac@test.rs"))).status, 401);
  const store = await signedIn("admin@test.rs");
  assert.equal(await requireAdmin(fakeRequest(), store), null);
  assert.equal((await requireAdmin(fakeRequest({ method: "POST" }), store)).status, 403);
  assert.equal((await requireAdmin(fakeRequest({ method: "POST", origin: "https://evil.example" }), store)).status, 403);
  assert.equal(await requireAdmin(fakeRequest({ method: "POST", origin: "http://localhost:3000" }), store), null);
});

test("customer validation requires contact and delivery fields", () => {
  const result = validateCustomer({ email: "nije-email", telefon: "12" });
  assert.equal(result.ok, false);
  for (const field of ["ime_prezime", "email", "telefon", "adresa", "grad"]) assert.ok(result.errors[field], field);

  const ok = validateCustomer({ ime_prezime: "Ana Anić", email: "ana@primer.rs", telefon: "060 123 4567", adresa: "Ulica 1", grad: "Beograd", postanski_broj: "11080" });
  assert.equal(ok.ok, true);
  assert.equal(validateCustomer({ ...ok.values, postanski_broj: "1108" }).ok, false);
});

test("content validation keeps only known fields and rejects non-https links", () => {
  const result = validateContent({
    hero: { title: "Naslov", subtitle: "Podnaslov", buttonText: "Dugme", extra: "x" },
    contact: { address: "A", city: "B", email: "a@b.rs", phone: "+381 62 000 000", instagram: "javascript:alert(1)" },
    seo: { title: "T", description: "D" },
    theme: { bgColor: "red" },
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors["contact.instagram"]);
  assert.equal(result.values.theme, undefined);
  assert.equal(result.values.hero.extra, undefined);
});

test("escapeHtml neutralises markup in e-mails", () => {
  assert.equal(escapeHtml('<img src=x onerror="a">'), "&lt;img src=x onerror=&quot;a&quot;&gt;");
});

test("product validation requires a known category, a whole positive price and an uploaded image path", () => {
  const categories = ["tapete", "izrada-nalepnica"];
  const good = validateProduct({ title: "Set nalepnica", category: "tapete", price: "1500", description: "", image: "" }, categories);
  assert.equal(good.ok, true);
  assert.equal(good.values.price, 1500);

  const bad = validateProduct({ title: "X", category: "proizvod", price: 12.5, image: "https://evil.example/x.jpg" }, categories);
  assert.equal(bad.ok, false);
  assert.deepEqual(Object.keys(bad.errors).sort(), ["category", "image", "price", "title"]);
  assert.equal(validateProduct({ title: "Ok naziv", category: "tapete", price: 0 }, categories).errors.price !== undefined, true);
  assert.equal(validateProduct({ title: "Ok naziv", category: "tapete", price: true }, categories).ok, false);
});
