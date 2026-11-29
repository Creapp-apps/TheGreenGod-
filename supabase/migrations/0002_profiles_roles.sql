-- Perfiles de staff con rol (admin | agente).

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'agente' check (role in ('admin', 'agente')),
  full_name text,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Helper security definer: evita recursión de RLS al consultar profiles
-- desde una policy sobre profiles.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and role = 'admin'
  );
$$;

revoke execute on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

create policy "profiles: lee el propio" on public.profiles
  for select to authenticated
  using (id = auth.uid());

create policy "profiles: admin lee todos" on public.profiles
  for select to authenticated
  using (public.is_admin());

-- Sin policies de insert/update/delete: solo service_role (o SQL) modifica perfiles.

-- Alta automática de perfil (rol 'agente') al crearse un usuario en auth.users.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, new.raw_user_meta_data ->> 'full_name')
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Primer admin: se asigna a mano (NO hardcodeado). Tras crear el usuario en
-- Supabase Auth, ejecutar en el SQL editor:
--   update public.profiles set role = 'admin'
--   where id = (select id from auth.users where email = 'tu@email.com');
