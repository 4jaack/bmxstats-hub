create table if not exists public.training_import_cursor (
  singleton boolean primary key default true check (singleton),
  last_transponder text,
  updated_at timestamptz not null default now()
);

alter table public.training_import_cursor enable row level security;
