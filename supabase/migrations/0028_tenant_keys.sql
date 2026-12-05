-- 0028: claves por ONG (Fase 1, Task 4).
--   1) Las unicidades globales pasan a ser por ONG: (tenant_id, ...). Se conservan los nombres de las
--      restricciones e índices porque la app mapea errores 23505 por nombre (members_dni_uidx, etc.).
--   2) unique (tenant_id, id) en cada tabla padre y cada FK simple entre tablas de tenant pasa a compuesta
--      (tenant_id, col) -> padre (tenant_id, id): una fila no puede apuntar a una fila de otra ONG.
--   3) business_settings: clave primaria (tenant_id, key).
--   4) dispensations.ticket_number: numeración por ONG con el contador 'ticket' (trigger BEFORE INSERT).

begin;

-- ---------- 1) Unicidades por ONG (mismo nombre, mismas condiciones) ----------
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('members', 'members_contact_id_key', 'contact_id'),
      ('conversations', 'conversations_channel_external_id_key', 'channel, external_id'),
      ('messages', 'messages_external_id_key', 'external_id'),
      ('org_documents', 'org_documents_file_path_key', 'file_path'),
      ('strains', 'strains_slug_key', 'slug'),
      ('suppliers', 'suppliers_name_key', 'name'),
      ('supplies', 'supplies_name_key', 'name'),
      ('finance_accounts', 'finance_accounts_name_key', 'name'),
      ('finance_accounts', 'finance_accounts_kind_key', 'kind'),
      ('finance_categories', 'finance_categories_kind_name_key', 'kind, name'),
      ('member_payments', 'member_payments_member_id_period_key', 'member_id, period'),
      ('member_payments', 'member_payments_movement_id_key', 'movement_id'),
      ('purchases', 'purchases_movement_id_key', 'movement_id'),
      ('asociacion_borradores', 'asociacion_borradores_conversation_id_key', 'conversation_id'),
      ('profiles', 'profiles_doctor_id_key', 'doctor_id'),
      ('dispensations', 'dispensations_ticket_number_key', 'ticket_number')
    ) as v (tbl, con, cols)
  loop
    execute format('alter table public.%I drop constraint %I', r.tbl, r.con);
    execute format('alter table public.%I add constraint %I unique (tenant_id, %s)', r.tbl, r.con, r.cols);
  end loop;
end
$$;

drop index public.members_dni_uidx;
create unique index members_dni_uidx on public.members (tenant_id, dni) where dni is not null;

drop index public.reprocann_cases_one_active;
create unique index reprocann_cases_one_active on public.reprocann_cases (tenant_id, contact_id)
  where status <> all (array['vencido'::text, 'rechazado'::text]);

-- ---------- 2) FK compuestas, recorridas desde el catálogo ----------
-- Alcance: toda FK de `public` de una sola columna cuya tabla de origen Y tabla destino tienen tenant_id.
-- Quedan simples, por diseño: las FK hacia auth.users (profiles.id), hacia public.tenants (<t>_tenant_id_fkey)
-- y hacia cualquier tabla sin tenant_id. Se conservan nombre, ON DELETE, ON UPDATE, MATCH y diferibilidad.
-- ON DELETE SET NULL / SET DEFAULT se escribe con lista de columnas, (col), para no anular tenant_id (NOT NULL).
do $$
declare
  fk record;
  parent regclass;
  del text;
  upd text;
  n int := 0;
begin
  -- 2a) unique (tenant_id, id) en cada padre referenciado
  for parent in
    select distinct k.confrelid::regclass
    from pg_constraint k
    join pg_namespace n on n.oid = k.connamespace
    where k.contype = 'f' and n.nspname = 'public' and array_length(k.conkey, 1) = 1
      and exists (select 1 from pg_attribute a where a.attrelid = k.conrelid and a.attname = 'tenant_id' and not a.attisdropped)
      and exists (select 1 from pg_attribute a where a.attrelid = k.confrelid and a.attname = 'tenant_id' and not a.attisdropped)
  loop
    execute format('alter table %s add constraint %I unique (tenant_id, id)',
      parent, (select relname from pg_class where oid = parent) || '_tenant_id_id_key');
  end loop;

  -- 2b) reemplazo de cada FK simple
  for fk in
    select k.oid, k.conname, k.conrelid::regclass as child, k.confrelid::regclass as parent,
           ca.attname as col, pa.attname as pcol,
           k.confdeltype, k.confupdtype, k.confmatchtype, k.condeferrable, k.condeferred
    from pg_constraint k
    join pg_namespace n on n.oid = k.connamespace
    join pg_attribute ca on ca.attrelid = k.conrelid and ca.attnum = k.conkey[1]
    join pg_attribute pa on pa.attrelid = k.confrelid and pa.attnum = k.confkey[1]
    where k.contype = 'f' and n.nspname = 'public' and array_length(k.conkey, 1) = 1
      and exists (select 1 from pg_attribute a where a.attrelid = k.conrelid and a.attname = 'tenant_id' and not a.attisdropped)
      and exists (select 1 from pg_attribute a where a.attrelid = k.confrelid and a.attname = 'tenant_id' and not a.attisdropped)
    order by k.conrelid::regclass::text, k.conname
  loop
    if fk.pcol <> 'id' then
      raise exception 'FK % referencia %.% (se esperaba id)', fk.conname, fk.parent, fk.pcol;
    end if;
    if fk.confmatchtype <> 's' then
      raise exception 'FK % no es MATCH SIMPLE', fk.conname;
    end if;

    del := case fk.confdeltype
      when 'a' then 'no action'
      when 'r' then 'restrict'
      when 'c' then 'cascade'
      when 'n' then format('set null (%I)', fk.col)
      when 'd' then format('set default (%I)', fk.col)
    end;
    -- ON UPDATE SET NULL/DEFAULT no admite lista de columnas y CASCADE arrastraría tenant_id: no hay casos hoy.
    if fk.confupdtype not in ('a', 'r') then
      raise exception 'FK % tiene ON UPDATE % (no soportado en FK compuesta)', fk.conname, fk.confupdtype;
    end if;
    upd := case fk.confupdtype when 'a' then 'no action' else 'restrict' end;

    execute format('alter table %s drop constraint %I', fk.child, fk.conname);
    execute format(
      'alter table %s add constraint %I foreign key (tenant_id, %I) references %s (tenant_id, id) on delete %s on update %s %s not valid',
      fk.child, fk.conname, fk.col, fk.parent, del, upd,
      case when not fk.condeferrable then 'not deferrable'
           when fk.condeferred then 'deferrable initially deferred'
           else 'deferrable initially immediate' end
    );
    execute format('alter table %s validate constraint %I', fk.child, fk.conname);
    n := n + 1;
  end loop;

  if n <> 47 then
    raise exception 'se esperaban 47 FK entre tablas de tenant, se convirtieron %', n;
  end if;
end
$$;

-- ---------- 3) business_settings por ONG ----------
alter table public.business_settings drop constraint business_settings_pkey;
alter table public.business_settings add constraint business_settings_pkey primary key (tenant_id, key);

-- ---------- 4) Tickets por ONG ----------
-- Inicializa el contador 'ticket' de cada ONG con su máximo actual (hoy solo TGG tiene filas; TGG queda
-- con contador aunque no tenga dispensas, para que el próximo sea max + 1).
insert into public.tenant_counters (tenant_id, key, value)
select '00000000-0000-4000-8000-000000000001'::uuid, 'ticket', 0
on conflict (tenant_id, key) do nothing;
insert into public.tenant_counters as c (tenant_id, key, value)
select d.tenant_id, 'ticket', max(d.ticket_number) from public.dispensations d group by d.tenant_id
on conflict (tenant_id, key) do update set value = greatest(c.value, excluded.value);

alter table public.dispensations alter column ticket_number drop default;
-- La secuencia queda sin uso (se elimina en una migración posterior); nadie más la usa.
revoke all on sequence public.dispensation_ticket_seq from authenticated, anon, public;

-- Mismo efecto que next_tenant_counter('ticket'), pero con la ONG de la fila (NEW.tenant_id, ya resuelta por
-- el default y por <t>_tenant_default) y no la del JWT: así también numera inserciones de service_role.
-- Sin parámetros (es función de trigger, no invocable por la API). Definer: el invocante no tiene acceso a
-- tenant_counters. El valor que mande el cliente se ignora. El UPSERT bloquea la fila del contador hasta el
-- fin de la transacción: concurrentes de la misma ONG se serializan y un rollback no deja huecos.
create or replace function public.assign_ticket_number()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.tenant_id is null then
    raise exception 'tenant_id requerido';
  end if;
  insert into public.tenant_counters as c (tenant_id, key, value)
  values (new.tenant_id, 'ticket', 1)
  on conflict (tenant_id, key) do update set value = c.value + 1
  returning c.value into new.ticket_number;
  return new;
end
$$;

revoke all on function public.assign_ticket_number() from public, anon, authenticated;

-- Nombre elegido para correr después de dispensations_tenant_default (los BEFORE corren por orden alfabético).
drop trigger if exists dispensations_ticket_number on public.dispensations;
create trigger dispensations_ticket_number
  before insert on public.dispensations
  for each row execute function public.assign_ticket_number();

commit;
