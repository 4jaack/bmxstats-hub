create or replace function public.get_track_rankings(requested_track text, requested_point text)
returns table(rider_id uuid, display_name text, club text, rider_class text, category text, best_time_ms integer, events_count integer)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select
    r.id,
    concat_ws(' ', r.first_name, r.last_name) as display_name,
    r.club,
    (array_agg(coalesce(nullif(btrim(tr.rider_class), ''), 'Non classé') order by tr.time_ms, s.session_date, s.id))[1] as rider_class,
    (array_agg(tr.category order by tr.time_ms, s.session_date, s.id))[1] as category,
    min(tr.time_ms)::integer as best_time_ms,
    count(distinct s.id)::integer as events_count
  from public.timing_results tr
  join public.sessions s on s.id = tr.session_id
  join public.riders r on r.id = tr.rider_id
  where s.track_name = requested_track
    and s.session_type = 'competition'
    and tr.timing_point = requested_point
    and requested_point in ('start', 'full_lap')
    and (requested_point <> 'start' or tr.time_ms >= 500)
  group by r.id, concat_ws(' ', r.first_name, r.last_name), r.club
  order by
    (array_agg(coalesce(nullif(btrim(tr.rider_class), ''), 'Non classé') order by tr.time_ms, s.session_date, s.id))[1],
    min(tr.time_ms),
    concat_ws(' ', r.first_name, r.last_name);
$function$;
