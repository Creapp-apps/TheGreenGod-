-- Roles de la ONG (parte 1: datos y funciones). Spec: docs/superpowers/specs/2026-12-03-roles-de-la-ong-design.md
--
-- ANTES DE APLICAR: hacer un respaldo (Supabase > Database > Backups, o pg_dump).
-- Aplicar en el SQL Editor de Supabase. Es aditiva: no toca ninguna política RLS (eso es 0025).
-- El código de la app acepta los roles viejos y los nuevos, así que funciona antes y después.
--
-- Verificación posterior:
--   select role, count(*) from public.profiles group by role;   -- no debe quedar 'admin' ni 'agente'
--   select id, role, active from public.profiles where role = 'presidente';  -- al menos uno

begin;

-- 1) Roles nuevos ------------------------------------------------------------------------
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.profiles'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.profiles drop constraint %I', c);
  end loop;
end $$;

update public.profiles set role = 'presidente'     where role = 'admin';
update public.profiles set role = 'administracion' where role = 'agente';

alter table public.profiles
  add constraint profiles_role_check
  check (role in ('presidente', 'administracion', 'tesoreria', 'medico', 'paciente'));

-- Quien se registra solo (futuro portal de pacientes) entra sin acceso al panel.
alter table public.profiles alter column role set default 'paciente';

-- 2) Médico vinculado y estado -------------------------------------------------------------
alter table public.profiles add column if not exists doctor_id uuid unique references public.doctors (id) on delete set null;
alter table public.profiles add column if not exists active boolean not null default true;

alter table public.profiles
  add constraint profiles_doctor_only_medico
  check (doctor_id is null or role = 'medico');

-- 3) Funciones de apoyo (security definer: evitan recursión de RLS al leer profiles) ----------
create or replace function public.current_app_role()
returns text
language sql stable security definer set search_path = public
as $$
  select role from public.profiles where id = auth.uid() and active
$$;

create or replace function public.is_staff()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and active and role <> 'paciente'
  )
$$;

-- Mantiene el nombre para no romper las políticas existentes (finanzas, documentos): ahora significa Presidente.
create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and active and role = 'presidente'
  )
$$;

create or replace function public.can_finance()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and active and role in ('presidente', 'tesoreria')
  )
$$;

create or replace function public.can_clinical()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and active and role in ('presidente', 'administracion', 'medico')
  )
$$;

create or replace function public.my_doctor_id()
returns uuid
language sql stable security definer set search_path = public
as $$
  select doctor_id from public.profiles where id = auth.uid() and active and role = 'medico'
$$;

revoke execute on function public.current_app_role(), public.is_staff(), public.is_admin(),
  public.can_finance(), public.can_clinical(), public.my_doctor_id() from public, anon;
grant execute on function public.current_app_role(), public.is_staff(), public.is_admin(),
  public.can_finance(), public.can_clinical(), public.my_doctor_id() to authenticated;

-- 4) Nunca dejar al sistema sin Presidente activo ------------------------------------------------
create or replace function public.guard_last_presidente()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if old.role = 'presidente' and old.active
     and (tg_op = 'DELETE' or new.role <> 'presidente' or not new.active) then
    if not exists (
      select 1 from public.profiles
      where role = 'presidente' and active and id <> old.id
    ) then
      raise exception 'ultimo_presidente';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_last_presidente on public.profiles;
create trigger profiles_guard_last_presidente
  before update or delete on public.profiles
  for each row execute function public.guard_last_presidente();

-- 5) Alta automática de perfil: rol 'paciente' (sin acceso). El rol real lo fija el Presidente. -------
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, role)
  values (new.id, new.raw_user_meta_data ->> 'full_name', 'paciente')
  on conflict (id) do nothing;
  return new;
end;
$$;

commit;
