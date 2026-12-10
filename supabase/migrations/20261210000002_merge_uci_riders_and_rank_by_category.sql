begin;

-- Keep the FFC rider row as the canonical profile when both organizations share a Sqorz member ID.
insert into public.rider_transponders (transponder_number, rider_id)
select distinct t.transponder_number, f.id
from public.riders uci
join public.riders f on f.source_person_id = substring(uci.source_person_id from 5)
join public.rider_transponders t on t.rider_id = uci.id
where uci.source_person_id like 'uci:%'
on conflict do nothing;

update public.timing_results tr
set rider_id = f.id
from public.riders uci
join public.riders f on f.source_person_id = substring(uci.source_person_id from 5)
where uci.source_person_id like 'uci:%'
  and tr.rider_id = uci.id;

delete from public.rider_transponders t
using public.riders uci
join public.riders f on f.source_person_id = substring(uci.source_person_id from 5)
where uci.source_person_id like 'uci:%'
  and t.rider_id = uci.id;

delete from public.riders uci
using public.riders f
where uci.source_person_id like 'uci:%'
  and f.source_person_id = substring(uci.source_person_id from 5);

create or replace function public.get_track_rankings_by_org(requested_track text, requested_point text, requested_org text)
returns table(rider_id uuid, display_name text, club text, rider_class text, category text, best_time_ms integer, events_count integer)
language sql stable security definer set search_path to 'public'
as $function$
  select r.id,
    concat_ws(' ', r.first_name, r.last_name) as display_name,
    r.club,
    coalesce(nullif(btrim(tr.rider_class), ''), 'Non classé') as rider_class,
    (array_agg(tr.category order by tr.time_ms, s.session_date, s.id))[1] as category,
    min(tr.time_ms)::integer as best_time_ms,
    count(distinct s.id)::integer as events_count
  from public.timing_results tr
  join public.sessions s on s.id = tr.session_id
  join public.riders r on r.id = tr.rider_id
  where s.track_name = requested_track
    and s.session_type = 'competition'
    and s.organization_code = requested_org
    and tr.timing_point = requested_point
    and requested_point in ('start', 'full_lap')
    and requested_org in ('ffc', 'uci')
    and (requested_point <> 'start' or tr.time_ms >= 500)
  group by r.id, concat_ws(' ', r.first_name, r.last_name), r.club,
    coalesce(nullif(btrim(tr.rider_class), ''), 'Non classé')
  order by coalesce(nullif(btrim(tr.rider_class), ''), 'Non classé'),
    min(tr.time_ms), concat_ws(' ', r.first_name, r.last_name);
$function$;

commit;
