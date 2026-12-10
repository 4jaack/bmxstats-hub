-- Rider Timed Data — schéma initial Supabase
create extension if not exists pgcrypto;

create table if not exists public.tracks (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  city text,
  source_org_code text,
  created_at timestamptz not null default now(),
  unique (name, source_org_code)
);

create table if not exists public.riders (
  id uuid primary key default gen_random_uuid(),
  first_name text not null,
  last_name text not null,
  club text,
  source_person_id text unique,
  created_at timestamptz not null default now()
);

-- Le numéro est conservé pour faire la recherche, mais aucune politique
-- publique ne permet de lire cette table directement.
create table if not exists public.rider_transponders (
  id uuid primary key default gen_random_uuid(),
  transponder_number text not null,
  rider_id uuid not null references public.riders(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (transponder_number, rider_id)
);
create index if not exists rider_transponders_number_idx on public.rider_transponders (lower(transponder_number));

create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  track_id uuid references public.tracks(id) on delete set null,
  session_type text not null check (session_type in ('competition','training')),
  title text not null,
  track_name text,
  session_date date not null,
  source text not null default 'sqorz',
  source_event_id text,
  source_url text,
  created_at timestamptz not null default now(),
  unique (source, source_event_id)
);

create table if not exists public.timing_results (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  rider_id uuid not null references public.riders(id) on delete cascade,
  timing_point text not null check (timing_point in ('start','first_straight','full_lap','other')),
  time_ms integer not null check (time_ms > 0),
  rider_class text,
  category text,
  start_grid text,
  source_result_id text,
  race_stage text,
  phase_order integer,
  race_order integer,
  created_at timestamptz not null default now(),
  unique (session_id, rider_id, timing_point, source_result_id)
);

create index if not exists riders_name_idx on public.riders (lower(last_name), lower(first_name));
create index if not exists sessions_track_date_idx on public.sessions (track_id, session_date desc);
create index if not exists results_rider_idx on public.timing_results (rider_id, session_id);
create index if not exists results_timing_point_idx on public.timing_results (timing_point, time_ms);

alter table public.tracks enable row level security;
alter table public.riders enable row level security;
alter table public.rider_transponders enable row level security;
alter table public.sessions enable row level security;
alter table public.timing_results enable row level security;

-- The importer uses the server-only service_role key. RLS stays enabled;
-- these grants allow its REST upserts without exposing write access to anon.
grant usage on schema public to service_role;
grant select, insert, update on public.tracks, public.riders, public.rider_transponders, public.sessions, public.timing_results to service_role;
grant usage on schema public to anon, authenticated;
grant select on public.tracks, public.sessions, public.timing_results to anon, authenticated;

create policy "Public can read tracks" on public.tracks for select to anon, authenticated using (true);
create policy "Public can read sessions" on public.sessions for select to anon, authenticated using (true);
create policy "Public can read timing results" on public.timing_results for select to anon, authenticated using (true);
revoke all on public.riders from anon, authenticated;

-- Un transpondeur permet de retrouver son pilote sans jamais renvoyer le numéro.
create or replace function public.search_riders(search_text text)
returns table (id uuid, display_name text, club text)
language sql stable security definer
set search_path = public
as $$
  select distinct r.id,
    concat_ws(' ', r.first_name, r.last_name) as display_name,
    r.club
  from public.riders r
  left join public.rider_transponders t on t.rider_id = r.id
  where concat_ws(' ', r.first_name, r.last_name) ilike '%' || search_text || '%'
     or lower(regexp_replace(t.transponder_number, '[^a-z0-9]', '', 'g')) = lower(regexp_replace(search_text, '[^a-z0-9]', '', 'g'))
     or (search_text ~ '[0-9]' and regexp_replace(t.transponder_number, '[^0-9]', '', 'g') like '%' || regexp_replace(search_text, '[^0-9]', '', 'g'))
  order by display_name
  limit 25;
$$;
revoke all on function public.search_riders(text) from public;
grant execute on function public.search_riders(text) to anon, authenticated;

drop function if exists public.get_public_rider_profile(uuid);
create function public.get_public_rider_profile(rider_uuid uuid)
returns table (id uuid, first_name text, last_name text, club text, transponders text[])
language sql stable security definer
set search_path = public
as $$
  select r.id, r.first_name, r.last_name, r.club,
    coalesce(array_agg(distinct t.transponder_number) filter (where t.transponder_number is not null), '{}'::text[]) as transponders
  from public.riders r
  left join public.rider_transponders t on t.rider_id = r.id
  where r.id = rider_uuid
  group by r.id
  limit 1;
$$;
revoke all on function public.get_public_rider_profile(uuid) from public;
grant execute on function public.get_public_rider_profile(uuid) to anon, authenticated;

create or replace function public.get_public_rider_stats(rider_uuid uuid)
returns table(start_top1 integer,start_top3 integer,start_top10 integer,arrival_top1 integer,arrival_top3 integer,arrival_top10 integer)
language sql stable security invoker
set search_path = public
as $
  with rider_sessions as (
    select distinct session_id from public.timing_results where rider_id=rider_uuid
  ),
  ranked as (
    select tr.rider_id,tr.timing_point,
      rank() over (
        partition by tr.session_id,tr.timing_point,coalesce(nullif(btrim(tr.rider_class),''),'Non classé'),tr.phase_order,tr.race_order
        order by tr.time_ms asc
      ) as place
    from public.timing_results tr
    join rider_sessions rs on rs.session_id=tr.session_id
    where tr.timing_point in ('start','full_lap')
      and (tr.timing_point <> 'start' or tr.time_ms >= 500)
  )
  select
    count(*) filter(where timing_point='start' and place=1)::integer,
    count(*) filter(where timing_point='start' and place<=3)::integer,
    count(*) filter(where timing_point='start' and place<=10)::integer,
    count(*) filter(where timing_point='full_lap' and place=1)::integer,
    count(*) filter(where timing_point='full_lap' and place<=3)::integer,
    count(*) filter(where timing_point='full_lap' and place<=10)::integer
  from ranked where rider_id=rider_uuid;
$;
revoke all on function public.get_public_rider_stats(uuid) from public;
grant execute on function public.get_public_rider_stats(uuid) to anon, authenticated;

drop function if exists public.get_track_rankings(text,text);
create function public.get_track_rankings(requested_track text, requested_point text)
returns table (rider_id uuid, display_name text, club text, rider_class text, category text, best_time_ms integer, events_count integer)
language sql stable security definer
set search_path = public
as $$
  select r.id, concat_ws(' ', r.first_name, r.last_name) as display_name, r.club,
    coalesce(nullif(btrim(tr.rider_class),''),'Non classé') as rider_class,
    max(tr.category) as category,
    min(tr.time_ms)::integer as best_time_ms,
    count(distinct s.id)::integer as events_count
  from public.timing_results tr
  join public.sessions s on s.id=tr.session_id
  join public.riders r on r.id=tr.rider_id
  where s.track_name=requested_track
    and s.session_type='competition'
    and tr.timing_point=requested_point
    and requested_point in ('start','full_lap')
    and (requested_point <> 'start' or tr.time_ms >= 500)
  group by r.id, concat_ws(' ', r.first_name, r.last_name), r.club, coalesce(nullif(btrim(tr.rider_class),''),'Non classé')
  order by coalesce(nullif(btrim(tr.rider_class),''),'Non classé'), min(tr.time_ms), concat_ws(' ',r.first_name,r.last_name);
$$;
revoke all on function public.get_track_rankings(text,text) from public;
grant execute on function public.get_track_rankings(text,text) to anon, authenticated;

