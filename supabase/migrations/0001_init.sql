-- PLANETATAPETA: initial schema.
--
-- The site reads the catalogue, prices and texts with the publishable key
-- (public read policies below). Everything else, and every write, goes through
-- the Next.js server with the secret key, which bypasses RLS. Orders have no
-- public policy at all, so customer data is never readable with the public key.
--
-- The project was created with "Grant API access to new tables automatically"
-- turned off, so every grant is explicit.

-- ── Settings: site texts and price overrides, one JSON value per key ─────────
create table public.settings (
  key text primary key check (key in ('content', 'prices')),
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- ── Design collections (Cvetne tapete, Dečiji stikeri, ...) ──────────────────
create table public.collections (
  category text not null check (category in ('tapete', 'zidni-stikeri')),
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  label text not null check (length(label) between 1 and 80),
  singular text not null check (length(singular) between 1 and 80),
  description text not null default '' check (length(description) <= 500),
  sort integer not null default 0,
  primary key (category, slug)
);

-- ── Designs ──────────────────────────────────────────────────────────────────
-- id is opaque and stable: orders and saved carts refer to it, so it does not
-- change when a design moves to another collection.
-- src is either a path in the site's public/ folder (designs that came with the
-- repository) or a public Storage URL; storage_path is set for the latter.
create table public.designs (
  id text primary key,
  category text not null,
  collection text not null,
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (length(name) between 1 and 120),
  src text not null,
  storage_path text,
  width integer not null check (width > 0),
  height integer not null check (height > 0),
  color text not null default '#e8e2d6' check (color ~ '^#[0-9a-f]{6}$'),
  recolorable boolean not null default false,
  featured boolean not null default false,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  unique (category, collection, slug),
  foreign key (category, collection) references public.collections (category, slug) on update cascade
);
create index designs_collection_idx on public.designs (category, collection, sort);

-- ── Fixed-price products (managed in the admin) ──────────────────────────────
create table public.products (
  id text primary key,
  data jsonb not null,
  sort integer not null default 0,
  created_at timestamptz not null default now()
);

-- ── Orders: customer data, server access only ────────────────────────────────
create table public.orders (
  id text primary key,
  created_at timestamptz not null default now(),
  status text not null default 'U obradi',
  data jsonb not null
);
create index orders_created_idx on public.orders (created_at desc);

-- ── Row level security ───────────────────────────────────────────────────────
alter table public.settings enable row level security;
alter table public.collections enable row level security;
alter table public.designs enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;

create policy "public read" on public.settings for select to anon, authenticated using (true);
create policy "public read" on public.collections for select to anon, authenticated using (true);
create policy "public read" on public.designs for select to anon, authenticated using (true);
create policy "public read" on public.products for select to anon, authenticated using (true);
-- orders: no policy, so anon and authenticated can read nothing.

grant select on public.settings, public.collections, public.designs, public.products to anon, authenticated;
grant select, insert, update, delete on public.settings, public.collections, public.designs, public.products, public.orders to service_role;

-- ── Storage: uploaded design and product images, publicly readable ───────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('images', 'images', true, 5242880, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;
