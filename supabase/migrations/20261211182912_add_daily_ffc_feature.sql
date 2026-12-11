create table public.daily_ffc_feature (
  day date primary key,
  rider_id uuid not null references public.riders(id) on delete cascade,
  feature jsonb not null
);

alter table public.daily_ffc_feature enable row level security;
revoke all on public.daily_ffc_feature from anon, authenticated;
grant select, insert on public.daily_ffc_feature to service_role;

create function public.get_daily_ffc_feature()
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  feature_day date := (statement_timestamp() at time zone 'Europe/Paris')::date;
  prior_rider uuid;
  selected_rider uuid;
  selected_feature jsonb;
begin
  select f.feature into selected_feature
  from public.daily_ffc_feature f
  where f.day = feature_day;

  if found then
    return selected_feature;
  end if;

  select f.rider_id into prior_rider
  from public.daily_ffc_feature f
  where f.day < feature_day
  order by f.day desc
  limit 1;

  with rider_times as (
    select tr.session_id, tr.timing_point, tr.rider_id,
      min(tr.time_ms) as best_time_ms, count(*) as attempts
    from public.sessions s
    join public.timing_results tr on tr.session_id = s.id
    where s.organization_code = 'ffc'
      and s.source = 'sqorz'
      and s.session_type = 'competition'
      and s.session_date <= feature_day
      and tr.timing_point in ('start', 'full_lap')
      and (tr.timing_point <> 'start' or tr.time_ms >= 500)
    group by tr.session_id, tr.timing_point, tr.rider_id
  ),
  ranked as (
    select rider_times.*,
      rank() over (partition by session_id, timing_point order by best_time_ms) as position
    from rider_times
  ),
  chosen as (
    select *
    from ranked
    where position <= 10 and attempts >= 2 and rider_id is distinct from prior_rider
    order by md5(session_id::text || feature_day::text),
      md5(session_id::text || timing_point || feature_day::text),
      md5(rider_id::text || feature_day::text)
    limit 1
  )
  select r.id, jsonb_build_object(
    'day', feature_day,
    'refreshAt', (feature_day + 1)::timestamp at time zone 'Europe/Paris',
    'riderId', r.id,
    'name', concat_ws(' ', r.first_name, r.last_name),
    'event', s.title,
    'eventDate', s.session_date,
    'point', c.timing_point,
    'position', c.position,
    'attempts', chart.attempts
  ) into selected_rider, selected_feature
  from chosen c
  join public.riders r on r.id = c.rider_id
  join public.sessions s on s.id = c.session_id
  cross join lateral (
    select jsonb_agg(jsonb_build_object(
      'label', case when t.race_stage = '—' then null else t.race_stage end,
      'timeMs', t.time_ms
    ) order by t.phase_order nulls last, t.race_order nulls last, t.id) as attempts
    from public.timing_results t
    where t.session_id = c.session_id and t.rider_id = c.rider_id
      and t.timing_point = c.timing_point
      and (t.timing_point <> 'start' or t.time_ms >= 500)
  ) chart;

  if selected_feature is null then
    return null;
  end if;

  insert into public.daily_ffc_feature(day, rider_id, feature)
  values (feature_day, selected_rider, selected_feature)
  on conflict (day) do nothing;

  select f.feature into selected_feature
  from public.daily_ffc_feature f
  where f.day = feature_day;

  return selected_feature;
end;
$function$;

revoke execute on function public.get_daily_ffc_feature() from public, anon, authenticated;
grant execute on function public.get_daily_ffc_feature() to service_role;
