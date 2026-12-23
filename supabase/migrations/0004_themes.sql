-- Themes: a subcategory may belong to another one ("Fudbal" to "Sport"). A row
-- without a parent is a theme of its collection, a row with one is a subcategory
-- of that theme. A design keeps a single reference: to the narrowest that fits.
--
-- Additive only. The code deployed before this migration keeps working: it does
-- not read the new column, and the functions keep their names and arguments.

alter table public.subcollections
  add column parent text check (parent <> slug),
  add constraint subcollections_parent_fkey foreign key (category, collection, parent)
    references public.subcollections (category, collection, slug) on update cascade;

-- The search also finds a design by the theme above its subcategory.
create or replace function public.designs_before_write() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.url_path is null then
    new.url_path := new.category || '/' || new.collection || '/' || new.slug;
  end if;
  new.search_text := public.fold_text(concat_ws(' ',
    new.name, replace(new.category, '-', ' '),
    (select c.label || ' ' || c.singular from public.collections c where c.category = new.category and c.slug = new.collection),
    (select concat_ws(' ', t.label, s.label) from public.subcollections s
      left join public.subcollections t on t.category = s.category and t.collection = s.collection and t.slug = s.parent
      where s.category = new.category and s.collection = new.collection and s.slug = new.subcollection),
    array_to_string(new.tags, ' '), array_to_string(new.synonyms, ' ')));
  if tg_op = 'UPDATE' then
    new.updated_at := clock_timestamp();
  end if;
  return new;
end $$;

create or replace function public.refresh_search_text() returns trigger
language plpgsql set search_path = ''
as $$
begin
  update public.designs d set search_text = '' where d.category = new.category and case tg_argv[0]
    when 'collection' then d.collection = to_jsonb(new)->>'slug'
    else d.collection = to_jsonb(new)->>'collection' and d.subcollection in (
      select s.slug from public.subcollections s
      where s.category = new.category and s.collection = to_jsonb(new)->>'collection' and to_jsonb(new)->>'slug' in (s.slug, s.parent)) end;
  return null;
end $$;

drop trigger subcollections_refresh_search on public.subcollections;
create trigger subcollections_refresh_search after update of label, parent on public.subcollections
for each row when (old.label is distinct from new.label or old.parent is distinct from new.parent)
execute function public.refresh_search_text('subcollection');

-- p_subcollection may be a theme: its subcategories are included.
create or replace function public.catalog_designs(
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
      and (p_subcollection is null or d.subcollection = p_subcollection or exists (
        select 1 from public.subcollections s
        where s.category = d.category and s.collection = d.collection and s.slug = d.subcollection and s.parent = p_subcollection))
      and not exists (select 1 from unnest(p_words) w where strpos(d.search_text, w) = 0)
  ), page as (
    select * from matches where position > greatest(p_offset, 0) order by position limit least(greatest(p_limit, 1), 100)
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(to_jsonb(p) - 'position' order by p.position) from page p), '[]'),
    'total', (select count(*) from matches))
$$;

create or replace function public.admin_filtered_designs(f jsonb) returns setof public.designs
language sql stable security invoker set search_path = ''
as $$
  select d.* from public.designs d
  left join public.design_sources s on s.design_id = d.id
  where (f->>'category' is null or d.category = f->>'category')
    and (f->>'collection' is null or d.collection = f->>'collection')
    and (f->>'subcollection' is null or d.subcollection = f->>'subcollection' or exists (
      select 1 from public.subcollections t
      where t.category = d.category and t.collection = d.collection and t.slug = d.subcollection and t.parent = f->>'subcollection'))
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
