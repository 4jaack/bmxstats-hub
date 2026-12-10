alter table public.sessions add column if not exists organization_code text not null default 'ffc';
alter table public.sessions add constraint sessions_organization_code_check check (organization_code in ('ffc','uci'));
create index if not exists sessions_org_track_type_idx on public.sessions (organization_code, track_name, session_type, session_date desc);

create or replace function public.get_track_rankings_by_org(requested_track text, requested_point text, requested_org text)
returns table(rider_id uuid, display_name text, club text, rider_class text, category text, best_time_ms integer, events_count integer)
language sql stable security definer set search_path to 'public'
as $function$
  select r.id, concat_ws(' ',r.first_name,r.last_name), r.club,
    (array_agg(coalesce(nullif(btrim(tr.rider_class),''),'Non classé') order by tr.time_ms,s.session_date,s.id))[1],
    (array_agg(tr.category order by tr.time_ms,s.session_date,s.id))[1],
    min(tr.time_ms)::integer, count(distinct s.id)::integer
  from public.timing_results tr join public.sessions s on s.id=tr.session_id join public.riders r on r.id=tr.rider_id
  where s.track_name=requested_track and s.session_type='competition' and s.organization_code=requested_org
    and tr.timing_point=requested_point and requested_point in ('start','full_lap') and requested_org in ('ffc','uci')
    and (requested_point<>'start' or tr.time_ms>=500)
  group by r.id,concat_ws(' ',r.first_name,r.last_name),r.club
  order by (array_agg(coalesce(nullif(btrim(tr.rider_class),''),'Non classé') order by tr.time_ms,s.session_date,s.id))[1],min(tr.time_ms),concat_ws(' ',r.first_name,r.last_name);
$function$;

create or replace function public.get_public_rider_stats_by_org(rider_uuid uuid, requested_org text)
returns table(start_top1 integer,start_top3 integer,start_top10 integer,arrival_top1 integer,arrival_top3 integer,arrival_top10 integer)
language sql stable set search_path to 'public'
as $function$
  with ranked as (
    select tr.rider_id,tr.timing_point,
      rank() over(partition by tr.session_id,tr.timing_point,coalesce(nullif(btrim(tr.rider_class),''),'Non classé') order by tr.time_ms asc) as place
    from public.timing_results tr join public.sessions s on s.id=tr.session_id
    where s.session_type='competition' and s.organization_code=requested_org and requested_org in ('ffc','uci')
      and tr.timing_point in ('start','full_lap') and (tr.timing_point<>'start' or tr.time_ms>=500)
      and exists(select 1 from public.timing_results mine where mine.session_id=tr.session_id and mine.rider_id=rider_uuid)
  )
  select count(*) filter(where timing_point='start' and place=1)::integer,count(*) filter(where timing_point='start' and place<=3)::integer,
    count(*) filter(where timing_point='start' and place<=10)::integer,count(*) filter(where timing_point='full_lap' and place=1)::integer,
    count(*) filter(where timing_point='full_lap' and place<=3)::integer,count(*) filter(where timing_point='full_lap' and place<=10)::integer
  from ranked where rider_id=rider_uuid;
$function$;
