create function public.get_track_ranking_points(requested_org text)
returns table(track_name text, points text[])
language sql
stable
security invoker
set search_path = ''
as $function$
  select available.track_name, array_agg(available.point order by available.point)
  from (
    select distinct s.track_name, p.point
    from public.sessions s
    left join public.tracks t on t.id = s.track_id
    cross join (values ('start'), ('first_straight'), ('full_lap')) p(point)
    where s.track_name is not null
      and requested_org in ('ffc', 'uci', 'australia', 'usabmx')
      and (
        (
          requested_org in ('ffc', 'uci', 'usabmx')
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
      and exists (
        select 1
        from public.timing_results tr
        where tr.session_id = s.id and tr.timing_point = p.point
        and (p.point <> 'start' or tr.time_ms >= 500)
        and (
          s.organization_code <> 'pinerivers'
          or s.track_name <> 'Nolan Park'
          or tr.time_ms >= case p.point
            when 'start' then 1700
            when 'first_straight' then 7500
            when 'full_lap' then 33000
          end
        )
      )
  ) available
  group by available.track_name;
$function$;

revoke execute on function public.get_track_ranking_points(text) from public;
grant execute on function public.get_track_ranking_points(text) to anon, authenticated;
