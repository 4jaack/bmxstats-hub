CREATE OR REPLACE FUNCTION public.get_track_rankings_page_by_org(requested_track text, requested_point text, requested_org text, requested_offset integer DEFAULT 0, requested_limit integer DEFAULT 1000)
 RETURNS TABLE(rider_id uuid, display_name text, club text, rider_class text, category text, best_time_ms integer, events_count integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    r.id,
    concat_ws(' ', r.first_name, r.last_name) as display_name,
    coalesce(
      (array_agg(nullif(btrim(tr.club), '') order by tr.time_ms asc, s.session_date desc, s.id)
        filter (where nullif(btrim(tr.club), '') is not null))[1],
      r.club
    ) as club,
    coalesce(nullif(btrim(tr.rider_class), ''), 'Non classé') as rider_class,
    (array_agg(tr.category order by tr.time_ms, s.session_date, s.id))[1] as category,
    min(tr.time_ms)::integer as best_time_ms,
    count(distinct s.id)::integer as events_count
  from public.timing_results tr
  join public.sessions s on s.id = tr.session_id
  join public.riders r on r.id = tr.rider_id
  left join public.tracks t on t.id = s.track_id
  where s.track_name = requested_track
    and tr.timing_point = requested_point
    and requested_point in ('start', 'first_straight', 'full_lap')
    and requested_org in ('ffc', 'uci', 'australia')
    and (
      (
        requested_org in ('ffc', 'uci')
        and s.session_type = 'competition'
        and s.source = 'sqorz'
        and s.organization_code = requested_org
      )
      or
      (
        requested_org = 'australia'
        and s.session_type = 'training'
        and s.source = 'my.sqorz'
        and (s.organization_code = 'australia' or t.source_org_code = 'pinerivers')
      )
      or
      (
        requested_org = 'australia'
        and s.organization_code = 'pinerivers'
        and (
          (s.session_type = 'competition' and s.source = 'sqorz')
          or (s.session_type = 'training' and s.source = 'sqorz-board')
        )
      )
    )
    and (requested_point <> 'start' or tr.time_ms >= 500)
    and (
      s.organization_code <> 'pinerivers'
      or s.track_name <> 'Nolan Park'
      or tr.time_ms >= case requested_point
        when 'start' then 1700
        when 'first_straight' then 7500
        when 'full_lap' then 33000
      end
    )
  group by r.id, concat_ws(' ', r.first_name, r.last_name), r.club,
    coalesce(nullif(btrim(tr.rider_class), ''), 'Non classé')
  order by coalesce(nullif(btrim(tr.rider_class), ''), 'Non classé'),
    min(tr.time_ms), concat_ws(' ', r.first_name, r.last_name), r.id
  limit least(greatest(coalesce(requested_limit, 1000), 1), 1000)
  offset greatest(coalesce(requested_offset, 0), 0);
$function$
