-- 0027: tenant_id en todas las tablas de negocio de `public` (Fase 1, Task 3, "expandir").
-- Un solo bloque DO recorre el catálogo (pg_tables), sin lista a mano: toda tabla nueva de `public` que exista
-- al correr esta migración queda cubierta; las posteriores las vigila la guardia de aislamiento.
-- Orden por tabla: columna nullable -> backfill a The Green God -> default -> not null -> FK -> índice -> triggers.
--
-- Backfill por lotes (procedimiento para tablas grandes en producción; hoy no hay datos reales, por eso aquí
-- va en un solo UPDATE por tabla):
--   1) alter table public.<t> add column tenant_id uuid;                         -- nullable, sin default
--   2) repetir hasta 0 filas afectadas, fuera de horario pico:
--        update public.<t> set tenant_id = '<TGG>'
--         where ctid in (select ctid from public.<t> where tenant_id is null limit 10000);
--      (commit entre lotes; en tablas con triggers de solo-inserción, deshabilitarlos solo durante el backfill)
--   3) alter table public.<t> alter column tenant_id set default public.current_tenant_id();
--   4) alter table public.<t> add constraint <t>_tenant_id_fkey foreign key (tenant_id) references public.tenants(id) not valid;
--      alter table public.<t> validate constraint <t>_tenant_id_fkey;             -- validación sin bloqueo largo
--   5) alter table public.<t> add constraint <t>_tenant_id_nn check (tenant_id is not null) not valid;
--      alter table public.<t> validate constraint <t>_tenant_id_nn;
--      alter table public.<t> alter column tenant_id set not null;  alter table ... drop constraint <t>_tenant_id_nn;
--   6) create index concurrently <t>_tenant_id_idx on public.<t> (tenant_id);   -- fuera de transacción
--   7) crear los triggers <t>_tenant_default y <t>_tenant_immutable.

begin;

do $$
declare
  tgg constant uuid := '00000000-0000-4000-8000-000000000001';
  t text;
begin
  for t in
    select tablename from pg_tables
    where schemaname = 'public'
      and tablename not in ('tenants', 'tenant_domains', 'tenant_counters')
    order by tablename
  loop
    execute format('alter table public.%I add column if not exists tenant_id uuid', t);

    -- El backfill no debe disparar los triggers propios de la tabla: finance_movements / stock_movements /
    -- purchases / purchase_items (*_no_update) abortan todo UPDATE, y los *_touch_updated_at / guard_* alterarían
    -- datos o validaciones que no corresponden a una migración. Se deshabilitan solo durante este UPDATE y se
    -- rehabilitan de inmediato (todos estaban habilitados). Los triggers de tenant se crean después.
    execute format('alter table public.%I disable trigger user', t);
    execute format('update public.%I set tenant_id = %L where tenant_id is null', t, tgg);
    execute format('alter table public.%I enable trigger user', t);

    execute format('alter table public.%I alter column tenant_id set default public.current_tenant_id()', t);
    execute format('alter table public.%I alter column tenant_id set not null', t);
    execute format(
      'alter table public.%I add constraint %I foreign key (tenant_id) references public.tenants (id)',
      t, t || '_tenant_id_fkey'
    );
    execute format('create index %I on public.%I (tenant_id)', t || '_tenant_id_idx', t);

    execute format('drop trigger if exists %I on public.%I', t || '_tenant_default', t);
    execute format(
      'create trigger %I before insert on public.%I for each row execute function public.tenant_default_fallback()',
      t || '_tenant_default', t
    );
    execute format('drop trigger if exists %I on public.%I', t || '_tenant_immutable', t);
    execute format(
      'create trigger %I before update of tenant_id on public.%I for each row execute function public.forbid_tenant_change()',
      t || '_tenant_immutable', t
    );
  end loop;
end
$$;

-- Alta de perfil. El tenant sale de app_metadata (solo escribible por service_role), NUNCA de user_metadata
-- (editable por el propio usuario). GoTrue (admin createUser) inserta el usuario SIN app_metadata.tenant_id y lo
-- escribe con un UPDATE posterior, así que en el INSERT el tenant todavía no se conoce:
--   * handle_new_user (AFTER INSERT): si el tenant se conoce lo usa; si no, deja tenant_id null y aplica el
--     default/fallback (hoy: la única ONG activa). Con 2+ ONG activas el fallback falla ('tenant_id requerido'):
--     en ese caso NO se crea el perfil todavía (no se rompe el alta del usuario en auth).
--   * handle_user_tenant_set (AFTER UPDATE OF raw_app_meta_data): cuando aparece un tenant válido en app_metadata
--     y el usuario aún no tiene perfil, lo crea con ese tenant. Si el perfil ya existe no se toca (tenant inmutable).
-- La Task 8 vuelve esto estricto. El resto de la lógica (rol 'paciente', on conflict) es idéntica a 0024.
create or replace function public.valid_app_tenant(p_meta jsonb)
returns uuid
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  raw text := p_meta ->> 'tenant_id';
  tid uuid;
begin
  if raw is not null and raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select t.id into tid from public.tenants t where t.id = raw::uuid;
  end if;
  return tid;
end;
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  begin
    insert into public.profiles (id, full_name, role, tenant_id)
    values (new.id, new.raw_user_meta_data ->> 'full_name', 'paciente', public.valid_app_tenant(new.raw_app_meta_data))
    on conflict (id) do nothing;
  exception when raise_exception then
    -- solo se tolera la falta de tenant (lo completa handle_user_tenant_set); cualquier otro error se propaga
    if sqlerrm <> 'tenant_id requerido' then
      raise;
    end if;
  end;
  return new;
end;
$$;

create or replace function public.handle_user_tenant_set()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  tid uuid := public.valid_app_tenant(new.raw_app_meta_data);
begin
  if tid is not null then
    insert into public.profiles (id, full_name, role, tenant_id)
    values (new.id, new.raw_user_meta_data ->> 'full_name', 'paciente', tid)
    on conflict (id) do nothing;
  end if;
  return new;
end;
$$;

revoke execute on function public.valid_app_tenant(jsonb), public.handle_new_user(), public.handle_user_tenant_set()
  from public, anon, authenticated;

drop trigger if exists on_auth_user_tenant_set on auth.users;
create trigger on_auth_user_tenant_set
  after update of raw_app_meta_data on auth.users
  for each row
  when (new.raw_app_meta_data -> 'tenant_id' is distinct from old.raw_app_meta_data -> 'tenant_id')
  execute function public.handle_user_tenant_set();

commit;
