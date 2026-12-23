-- Design catalogue: visibility, subcategories, tags, search and import sources.
--
-- Additive only. Every design that exists now stays active and keeps its URL;
-- designs added from now on are inactive until an admin activates them.
-- The code deployed before this migration keeps working: it selects the columns
-- it knows and inserts rows without the new ones.

-- ── Subcategories of a collection ────────────────────────────────────────────
create table public.subcollections (
  category text not null,
  collection text not null,
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  label text not null check (length(label) between 1 and 80),
  sort integer not null default 0,
  primary key (category, collection, slug),
  foreign key (category, collection) references public.collections (category, slug) on update cascade on delete cascade
);
alter table public.subcollections enable row level security;
create policy "public read" on public.subcollections for select to anon, authenticated using (true);
grant select on public.subcollections to anon, authenticated;
grant select, insert, update, delete on public.subcollections to service_role;

-- ── Designs ──────────────────────────────────────────────────────────────────
-- url_path is the public address ("zidni-stikeri/decije/deciji-stiker-07"). It is
-- set once: a new name or another collection does not change it.
alter table public.designs
  add column active boolean not null default true,
  add column archived_at timestamptz,
  add column subcollection text,
  add column url_path text,
  add column alt text not null default '' check (length(alt) <= 300),
  add column tags text[] not null default '{}',
  add column synonyms text[] not null default '{}',
  add column thumb_src text,
  add column thumb_path text,
  add column image_status text not null default 'ready' check (image_status in ('ready', 'problem')),
  add column image_note text not null default '',
  add column search_text text not null default '',
  add column updated_at timestamptz not null default now();

-- The default above made the existing designs active; new ones start inactive.
alter table public.designs alter column active set default false;

update public.designs set url_path = category || '/' || collection || '/' || slug, alt = name;

alter table public.designs
  alter column url_path set not null,
  add constraint designs_url_path_key unique (url_path),
  add constraint designs_subcollection_fkey foreign key (category, collection, subcollection)
    references public.subcollections (category, collection, slug) on update cascade,
  add constraint designs_active_complete check (
    not active or (archived_at is null and image_status = 'ready' and length(btrim(alt)) > 0 and length(btrim(src)) > 0)
  );

create index designs_public_idx on public.designs (category, collection, sort, id) where active and archived_at is null;

-- ── Where imported designs come from. Private: no policy, no public grant ────
-- A row outlives its design (design_id becomes null), so a deleted motif is not
-- imported again.
create table public.design_sources (
  source_id text primary key,
  sha256 text not null unique check (sha256 ~ '^[0-9a-f]{64}$'),
  design_id text unique references public.designs (id) on update cascade on delete set null,
  original_path text not null,
  other_paths text[] not null default '{}',
  batch text not null,
  review text not null default '',
  warnings jsonb not null default '[]' check (jsonb_typeof(warnings) = 'array'),
  similar_to jsonb not null default '[]' check (jsonb_typeof(similar_to) = 'array'),
  source_info jsonb not null default '{}',
  imported_at timestamptz not null default now(),
  image_replaced_at timestamptz,
  deleted_at timestamptz
);
create index design_sources_batch_idx on public.design_sources (batch);
alter table public.design_sources enable row level security;
revoke all on public.design_sources from public, anon, authenticated;
grant select, insert, update, delete on public.design_sources to service_role;

-- ── Search text, kept current by triggers ────────────────────────────────────
-- The same folding as fold() in lib/search.js: lowercase, no diacritics, đ → dj.
create function public.fold_text(value text) returns text
language sql immutable parallel safe set search_path = ''
as $$
  select translate(replace(lower(coalesce(value, '')), 'đ', 'dj'),
    'čćžšáàâäãåéèêëíìîïóòôöõúùûüýñç', 'cczsaaaaaaeeeeiiiiooooouuuuync')
$$;

create function public.designs_before_write() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.url_path is null then
    new.url_path := new.category || '/' || new.collection || '/' || new.slug;
  end if;
  new.search_text := public.fold_text(concat_ws(' ',
    new.name, replace(new.category, '-', ' '),
    (select c.label || ' ' || c.singular from public.collections c where c.category = new.category and c.slug = new.collection),
    (select s.label from public.subcollections s where s.category = new.category and s.collection = new.collection and s.slug = new.subcollection),
    array_to_string(new.tags, ' '), array_to_string(new.synonyms, ' ')));
  if tg_op = 'UPDATE' then
    new.updated_at := clock_timestamp();
  end if;
  return new;
end $$;

create trigger designs_before_write before insert or update on public.designs
for each row execute function public.designs_before_write();

create function public.refresh_search_text() returns trigger
language plpgsql set search_path = ''
as $$
begin
  update public.designs d set search_text = '' where d.category = new.category and case tg_argv[0]
    when 'collection' then d.collection = to_jsonb(new)->>'slug'
    else d.collection = to_jsonb(new)->>'collection' and d.subcollection = to_jsonb(new)->>'slug' end;
  return null;
end $$;

create trigger collections_refresh_search after update of label, singular on public.collections
for each row when (old.label is distinct from new.label or old.singular is distinct from new.singular)
execute function public.refresh_search_text('collection');
create trigger subcollections_refresh_search after update of label on public.subcollections
for each row when (old.label is distinct from new.label)
execute function public.refresh_search_text('subcollection');

update public.designs set search_text = '';

-- ── Public access: active designs only ───────────────────────────────────────
alter policy "public read" on public.designs using (active and archived_at is null);

-- One page of the public catalogue: only the fields a card needs, and whether
-- there is more. Runs with the caller's rights, and filters explicitly as well.
create function public.catalog_designs(
  p_category text default null, p_collection text default null, p_subcollection text default null,
  p_words text[] default '{}', p_limit integer default 24, p_offset integer default 0
) returns jsonb
language sql stable security invoker set search_path = ''
as $$
  with matches as (
    select d.id, d.name, d.category, d.collection, d.url_path, d.src, d.thumb_src, d.width, d.height, d.color, d.recolorable,
      row_number() over (order by
        case when cardinality(p_words) = 0 or not exists (select 1 from unnest(p_words) w where strpos(public.fold_text(d.name), w) = 0) then 0 else 1 end,
        d.category, c.sort, d.sort, d.name, d.id) as position
    from public.designs d
    join public.collections c on c.category = d.category and c.slug = d.collection
    where d.active and d.archived_at is null
      and (p_category is null or d.category = p_category)
      and (p_collection is null or d.collection = p_collection)
      and (p_subcollection is null or d.subcollection = p_subcollection)
      and not exists (select 1 from unnest(p_words) w where strpos(d.search_text, w) = 0)
  ), page as (
    select * from matches where position > greatest(p_offset, 0) order by position limit least(greatest(p_limit, 1), 100)
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(to_jsonb(p) - 'position' order by p.position) from page p), '[]'),
    'total', (select count(*) from matches))
$$;

-- Active designs per collection and subcategory.
create function public.catalog_counts() returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select coalesce(jsonb_agg(t), '[]') from (
    select category, collection, subcollection, count(*)::int as count
    from public.designs where active and archived_at is null group by 1, 2, 3
  ) t
$$;

-- Addresses of all active designs (sitemap). One JSON value, so no row limit applies.
create function public.catalog_paths() returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select coalesce(jsonb_agg(url_path order by url_path), '[]') from public.designs where active and archived_at is null
$$;

-- The designs that follow the given one in its collection, from the start again after the last.
create function public.catalog_related(p_id text, p_limit integer default 4) returns jsonb
language sql stable security invoker set search_path = ''
as $$
  with siblings as (
    select d.*, row_number() over (order by d.sort, d.name, d.id) as position
    from public.designs d
    join public.designs me on me.id = p_id and me.category = d.category and me.collection = d.collection
    where d.active and d.archived_at is null
  ), me as (select position from siblings where id = p_id)
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'category', s.category, 'collection', s.collection,
      'url_path', s.url_path, 'src', s.src, 'thumb_src', s.thumb_src, 'width', s.width, 'height', s.height, 'color', s.color, 'recolorable', s.recolorable)
      order by s.after, s.position), '[]')
  from (
    select siblings.*, case when position > (select position from me) then 0 else 1 end as after
    from siblings where id <> p_id order by after, position limit least(greatest(p_limit, 1), 24)
  ) s
$$;

-- ── Admin functions: service_role only ───────────────────────────────────────

-- Designs matching the admin filter. f: { category, collection, subcollection, status, warnings, words }
create function public.admin_filtered_designs(f jsonb) returns setof public.designs
language sql stable security invoker set search_path = ''
as $$
  select d.* from public.designs d
  left join public.design_sources s on s.design_id = d.id
  where (f->>'category' is null or d.category = f->>'category')
    and (f->>'collection' is null or d.collection = f->>'collection')
    and (f->>'subcollection' is null or d.subcollection = f->>'subcollection')
    and case coalesce(f->>'status', 'all')
      when 'active' then d.active
      when 'inactive' then not d.active and d.archived_at is null
      when 'archived' then d.archived_at is not null
      else d.archived_at is null end
    and case coalesce(f->>'warnings', 'all')
      when 'all' then true
      when 'none' then d.image_status = 'ready' and jsonb_array_length(coalesce(s.warnings, '[]')) = 0
      when 'any' then d.image_status = 'problem' or jsonb_array_length(coalesce(s.warnings, '[]')) > 0
      when 'image' then d.image_status = 'problem'
      else coalesce(s.warnings, '[]') @> jsonb_build_array(jsonb_build_object('type', f->>'warnings')) end
    and not exists (select 1 from jsonb_array_elements_text(coalesce(f->'words', '[]')) w
      where strpos(d.search_text, w) = 0 and strpos(coalesce(s.source_id, ''), w) = 0)
$$;

create function public.admin_list_designs(f jsonb, p_limit integer default 24, p_offset integer default 0) returns jsonb
language sql stable security invoker set search_path = ''
as $$
  with matches as (
    select d.*, row_number() over (order by d.category, c.sort, d.sort, d.name, d.id) as position
    from public.admin_filtered_designs(f) d
    join public.collections c on c.category = d.category and c.slug = d.collection
  ), page as (
    select * from matches where position > greatest(p_offset, 0) order by position limit least(greatest(p_limit, 1), 100)
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg((to_jsonb(p) - 'position' - 'search_text') || jsonb_build_object('source',
        case when s.source_id is null then null else jsonb_build_object('id', s.source_id, 'path', s.original_path, 'review', s.review,
          'warnings', s.warnings, 'similar', s.similar_to, 'info', s.source_info, 'imageReplacedAt', s.image_replaced_at) end)
        order by p.position)
      from page p left join public.design_sources s on s.design_id = p.id), '[]'),
    'filtered', (select count(*) from matches),
    'total', (select count(*) from public.designs where archived_at is null),
    'active', (select count(*) from public.designs where active),
    'inactive', (select count(*) from public.designs where not active and archived_at is null),
    'archived', (select count(*) from public.designs where archived_at is not null))
$$;

-- Every design matching the filter, as { id, v }: the exact set a bulk action is confirmed for.
create function public.admin_design_ids(f jsonb) returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'v', d.updated_at, 'warned',
    d.image_status = 'problem' or jsonb_array_length(coalesce(s.warnings, '[]')) > 0) order by d.id), '[]')
  from public.admin_filtered_designs(f) d left join public.design_sources s on s.design_id = d.id
$$;

-- Activates or deactivates exactly the listed designs. A design changed since it was
-- selected (v), or not ready to be shown, is left alone and reported with the reason.
create function public.admin_set_active(p_items jsonb, p_active boolean) returns jsonb
language plpgsql volatile security invoker set search_path = ''
as $$
declare
  item jsonb;
  d public.designs;
  reason text;
  done jsonb := '[]';
  failed jsonb := '[]';
begin
  for item in select value from jsonb_array_elements(p_items) order by value->>'id' loop
    select * into d from public.designs where id = item->>'id' for update;
    reason := case
      when d.id is null then 'Dizajn više ne postoji.'
      when d.updated_at is distinct from (item->>'v')::timestamptz then 'Izmenjen je u međuvremenu. Osvežite listu i izaberite ga ponovo.'
      when not p_active then null
      when d.archived_at is not null then 'Arhiviran je. Prvo ga vratite iz arhive.'
      when d.image_status = 'problem' then 'Slika nije spremna: ' || coalesce(nullif(d.image_note, ''), 'proverite je.')
      when btrim(d.src) = '' then 'Nema sliku.'
      when btrim(d.alt) = '' then 'Nema alt tekst.'
      when btrim(d.name) = '' then 'Nema naziv.'
    end;
    if reason is not null then
      failed := failed || jsonb_build_array(jsonb_build_object('id', item->>'id', 'name', coalesce(d.name, item->>'id'), 'reason', reason));
    else
      if d.active is distinct from p_active then
        update public.designs set active = p_active where id = d.id returning * into d;
      end if;
      done := done || jsonb_build_array(jsonb_build_object('id', d.id, 'v', d.updated_at));
    end if;
  end loop;
  return jsonb_build_object('done', done, 'failed', failed);
end $$;

-- Adds a design (always inactive) and, for an import, its source, in one transaction.
-- Picks a free slug: base, base-2, … Ids and addresses used by other designs are not reused.
create function public.admin_insert_design(p jsonb, p_source jsonb default null) returns jsonb
language plpgsql volatile security invoker set search_path = ''
as $$
declare
  cat text := p->>'category';
  col text := p->>'collection';
  base text := coalesce(nullif(p->>'slug', ''), 'dizajn');
  candidate text := base;
  n integer := 2;
  d public.designs;
begin
  perform pg_advisory_xact_lock(hashtext('designs:' || cat || '/' || col));
  if p_source is not null and exists (select 1 from public.design_sources where source_id = p_source->>'source_id' or sha256 = p_source->>'sha256') then
    return jsonb_build_object('skipped', true);
  end if;
  while exists (select 1 from public.designs x where (x.category = cat and x.collection = col and x.slug = candidate)
      or x.url_path = cat || '/' || col || '/' || candidate or x.id = cat || '/' || col || '/' || candidate) loop
    candidate := base || '-' || n;
    n := n + 1;
  end loop;
  insert into public.designs (id, category, collection, subcollection, slug, url_path, name, alt, tags, synonyms, src, storage_path, thumb_src, thumb_path,
    width, height, color, recolorable, image_status, image_note, sort, active)
  values (cat || '/' || col || '/' || candidate, cat, col, p->>'subcollection', candidate, cat || '/' || col || '/' || candidate, p->>'name', coalesce(p->>'alt', ''),
    array(select jsonb_array_elements_text(coalesce(p->'tags', '[]'))), array(select jsonb_array_elements_text(coalesce(p->'synonyms', '[]'))),
    p->>'src', p->>'storage_path', p->>'thumb_src', p->>'thumb_path', (p->>'width')::int, (p->>'height')::int, coalesce(p->>'color', '#ffffff'),
    coalesce((p->>'recolorable')::boolean, false), coalesce(p->>'image_status', 'ready'), coalesce(p->>'image_note', ''),
    (select coalesce(max(x.sort), 0) + 1 from public.designs x where x.category = cat and x.collection = col), false)
  returning * into d;
  if p_source is not null then
    insert into public.design_sources (source_id, sha256, design_id, original_path, other_paths, batch, review, warnings, similar_to, source_info)
    values (p_source->>'source_id', p_source->>'sha256', d.id, p_source->>'original_path',
      array(select jsonb_array_elements_text(coalesce(p_source->'other_paths', '[]'))), p_source->>'batch', coalesce(p_source->>'review', ''),
      coalesce(p_source->'warnings', '[]'), coalesce(p_source->'similar_to', '[]'), coalesce(p_source->'source_info', '{}'));
  end if;
  return to_jsonb(d) - 'search_text';
end $$;

-- Moves a design one place up or down within its collection.
create function public.admin_move_design(p_id text, p_delta integer) returns void
language plpgsql volatile security invoker set search_path = ''
as $$
declare
  d public.designs;
begin
  select * into d from public.designs where id = p_id;
  if d.id is null then return; end if;
  perform pg_advisory_xact_lock(hashtext('designs:' || d.category || '/' || d.collection));
  with numbered as (
    select id, row_number() over (order by sort, name, id)::int as place from public.designs
    where category = d.category and collection = d.collection and archived_at is null
  ), target as (
    select place as here, place + sign(p_delta)::int as there from numbered where id = p_id
  ), moved as (
    select n.id, case when n.place = t.here then t.there when n.place = t.there then t.here else n.place end as place
    from numbered n cross join target t
    where t.there between 1 and (select count(*) from numbered)
  )
  update public.designs x set sort = m.place from moved m where x.id = m.id and x.sort is distinct from m.place;
end $$;

-- Which of these designs appear in orders.
create function public.admin_ordered_designs(p_ids text[]) returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select coalesce(jsonb_agg(i), '[]') from unnest(p_ids) i
  where exists (select 1 from public.orders o where o.data->'items' @> jsonb_build_array(jsonb_build_object('designId', i)))
$$;

-- Which of these Storage files nothing uses: no design, product or order.
create function public.admin_unused_files(p_paths text[]) returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select coalesce(jsonb_agg(f), '[]') from unnest(p_paths) f
  where not exists (select 1 from public.designs d where f in (d.storage_path, d.thumb_path) or strpos(d.src, f) > 0 or strpos(coalesce(d.thumb_src, ''), f) > 0)
    and not exists (select 1 from public.products p where strpos(p.data::text, f) > 0)
    and not exists (select 1 from public.orders o where strpos(o.data::text, f) > 0)
$$;

-- Deletes a design for good, unless an order contains it. The source row stays,
-- so the motif is not imported again. Returns the files that are no longer needed.
create function public.admin_delete_design(p_id text) returns jsonb
language plpgsql volatile security invoker set search_path = ''
as $$
declare
  d public.designs;
begin
  select * into d from public.designs where id = p_id for update;
  if d.id is null then return jsonb_build_object('deleted', false, 'reason', 'missing'); end if;
  if jsonb_array_length(public.admin_ordered_designs(array[p_id])) > 0 then
    return jsonb_build_object('deleted', false, 'reason', 'ordered');
  end if;
  update public.design_sources set deleted_at = now() where design_id = p_id;
  delete from public.designs where id = p_id;
  return jsonb_build_object('deleted', true, 'files',
    public.admin_unused_files(array_remove(array[d.storage_path, d.thumb_path], null)));
end $$;

revoke execute on function public.designs_before_write(), public.refresh_search_text() from public, anon, authenticated;
revoke execute on function public.admin_filtered_designs(jsonb), public.admin_list_designs(jsonb, integer, integer), public.admin_design_ids(jsonb),
  public.admin_set_active(jsonb, boolean), public.admin_insert_design(jsonb, jsonb), public.admin_move_design(text, integer),
  public.admin_ordered_designs(text[]), public.admin_unused_files(text[]), public.admin_delete_design(text) from public, anon, authenticated;
grant execute on function public.admin_filtered_designs(jsonb), public.admin_list_designs(jsonb, integer, integer), public.admin_design_ids(jsonb),
  public.admin_set_active(jsonb, boolean), public.admin_insert_design(jsonb, jsonb), public.admin_move_design(text, integer),
  public.admin_ordered_designs(text[]), public.admin_unused_files(text[]), public.admin_delete_design(text) to service_role;
revoke execute on function public.fold_text(text), public.catalog_designs(text, text, text, text[], integer, integer), public.catalog_counts(),
  public.catalog_paths(), public.catalog_related(text, integer) from public;
grant execute on function public.fold_text(text), public.catalog_designs(text, text, text, text[], integer, integer), public.catalog_counts(),
  public.catalog_paths(), public.catalog_related(text, integer) to anon, authenticated, service_role;
