-- Payment state is server-only. JSON is stored as text to preserve exact voucher/segment serialization.
create table public.conva_store (
  namespace text not null check (namespace in ('server','client')),
  key text not null,
  revision uuid not null default gen_random_uuid(),
  value text,
  primary key (namespace, key)
);
alter table public.conva_store enable row level security;
revoke all on public.conva_store from public, anon, authenticated, service_role;
grant select, insert, update on public.conva_store to service_role;
