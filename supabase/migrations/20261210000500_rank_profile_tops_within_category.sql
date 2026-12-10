create or replace function public.get_public_rider_stats(rider_uuid uuid)
returns table(start_top1 integer, start_top3 integer, start_top10 integer, arrival_top1 integer, arrival_top3 integer, arrival_top10 integer)
language sql
stable
set search_path to 'public'
as $function$
  with rider_sessions as (
    select distinct tr.session_id
    from public.timing_results tr
    join public.sessions s on s.id = tr.session_id
    where tr.rider_id = rider_uuid
      and s.session_type = 'competition'
  ),
  ranked as (
    select tr.rider_id, tr.timing_point,
      rank() over (
        partition by tr.session_id, tr.timing_point, coalesce(nullif(btrim(tr.rider_class), ''), 'Non classé')
        order by tr.time_ms asc
      ) as place
    from public.timing_results tr
    join public.sessions s on s.id = tr.session_id
    join rider_sessions rs on rs.session_id = tr.session_id
    where tr.timing_point in ('start', 'full_lap')
      and s.session_type = 'competition'
      and (tr.timing_point <> 'start' or tr.time_ms >= 500)
  )
  select
    count(*) filter (where timing_point = 'start' and place = 1)::integer,
    count(*) filter (where timing_point = 'start' and place <= 3)::integer,
    count(*) filter (where timing_point = 'start' and place <= 10)::integer,
    count(*) filter (where timing_point = 'full_lap' and place = 1)::integer,
    count(*) filter (where timing_point = 'full_lap' and place <= 3)::integer,
    count(*) filter (where timing_point = 'full_lap' and place <= 10)::integer
  from ranked
  where rider_id = rider_uuid;
$function$;
