create table public.rider_favorites (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  rider_id uuid not null references public.riders(id) on delete cascade,
  organization_code text not null check (organization_code in ('ffc', 'uci', 'pinerivers', 'usabmx')),
  created_at timestamptz not null default now(),
  primary key (user_id, rider_id)
);

alter table public.rider_favorites enable row level security;
revoke all on public.rider_favorites from public, anon, authenticated;
grant select, delete on public.rider_favorites to authenticated;
grant insert (rider_id, organization_code) on public.rider_favorites to authenticated;

create policy "Read own rider favorites"
on public.rider_favorites for select to authenticated
using (user_id = (select auth.uid()));

create policy "Add own rider favorites"
on public.rider_favorites for insert to authenticated
with check (user_id = (select auth.uid()));

create policy "Remove own rider favorites"
on public.rider_favorites for delete to authenticated
using (user_id = (select auth.uid()));

create function public.enforce_rider_favorite_limit()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 9310));

  if not exists (
    select 1 from public.rider_favorites f where f.user_id = new.user_id and f.rider_id = new.rider_id
  ) and (
    select count(*) from public.rider_favorites f where f.user_id = new.user_id
  ) >= 10 then
    raise exception 'favorites_limit_reached';
  end if;

  return new;
end;
$function$;

revoke execute on function public.enforce_rider_favorite_limit() from public, anon, authenticated;

create trigger enforce_rider_favorite_limit
before insert on public.rider_favorites
for each row execute function public.enforce_rider_favorite_limit();

create function public.list_my_rider_favorites()
returns table(rider_id uuid, organization_code text, first_name text, last_name text)
language sql
stable
security invoker
set search_path = ''
as $function$
  select f.rider_id, f.organization_code, r.first_name, r.last_name
  from public.rider_favorites f
  cross join lateral public.get_public_rider_profile(f.rider_id) r
  where f.user_id = (select auth.uid())
  order by f.created_at desc, f.rider_id;
$function$;

revoke execute on function public.list_my_rider_favorites() from public, anon, authenticated;
grant execute on function public.list_my_rider_favorites() to authenticated;
