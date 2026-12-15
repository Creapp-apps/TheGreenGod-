-- 0090: portal del paciente y pedido de dispensa (spec docs/superpowers/specs/2026-12-15-portal-paciente-dispensa-design.md).
--
--   - strains.price_per_gram: precio por gramo de cada genética (sin precio = no se puede pedir desde el portal).
--   - patient_login_codes: códigos de ingreso de un solo uso (solo el hash), con vencimiento e intentos.
--   - patient_orders / patient_order_items: el pedido del paciente (precios copiados al momento) y su estado.
--
-- RLS habilitada y forzada; tenant_isolation restrictiva (como 0084); tenant_id inmutable.
-- Los permisos de tenant_service los genera la migración siguiente (scripts/gen-tenant-service-trim.ts).
-- Solo suma. Reversa: drop de las tres tablas y de la columna.

begin;

-- `paciente` pasa a ser slug reservado (es la ruta /paciente). Misma lista que 0057 más 'paciente'. Una ONG que ya usara ese
-- slug sigue funcionando: el chequeo solo se aplica al crear o cambiar el slug.
create or replace function public.is_reserved_slug(p text)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select p = any (
    array['admin', 'api', 'app', 'www', 'login', 'plataforma', '_next', 'static', 'public', 'assets',
          'auth', 'webhooks', 'cron', 'status', 'soporte', 'miong',
          'recuperar', 'invitacion', 'acceso-denegado', 'ui-mobile', 'portal', 'paciente',
          'consola',
          'asociarme', 'catalogo', 'contacto', 'eliminar-datos', 'guias', 'privacidad', 'terminos', 'turnos', 'landing',
          'mail', 'smtp', 'ftp', 'ns1', 'ns2', 'cdn', 'docs', 'blog', 'help', 'support', 'dev', 'staging', 'test', 'billing']
  )
$$;

alter table public.strains add column if not exists price_per_gram numeric(12, 2) check (price_per_gram is null or price_per_gram >= 0);

create table public.patient_login_codes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  attempts integer not null default 0,
  created_at timestamptz not null default now()
);
create index patient_login_codes_member_idx on public.patient_login_codes (tenant_id, member_id, created_at desc);

create table public.patient_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  order_number integer not null,
  member_id uuid not null references public.members (id) on delete cascade,
  status text not null default 'borrador' check (status in ('borrador', 'pago_por_verificar', 'pago_verificado', 'preparado', 'entregado', 'rechazado')),
  total numeric(12, 2) not null default 0,
  proof_file text,
  proof_name text,
  created_at timestamptz not null default now(),
  submitted_at timestamptz,
  reviewed_by uuid,
  reviewed_at timestamptz,
  reject_reason text,
  unique (tenant_id, order_number)
);
create index patient_orders_member_idx on public.patient_orders (tenant_id, member_id, created_at desc);
create index patient_orders_status_idx on public.patient_orders (tenant_id, status, created_at desc);

create table public.patient_order_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  order_id uuid not null references public.patient_orders (id) on delete cascade,
  strain_id uuid references public.strains (id) on delete set null,
  strain_name text not null,
  unit_price numeric(12, 2) not null check (unit_price >= 0),
  quantity numeric(8, 2) not null check (quantity > 0 and quantity <= 1000)
);
create index patient_order_items_order_idx on public.patient_order_items (tenant_id, order_id);

do $$
declare
  t text;
begin
  foreach t in array array['patient_login_codes', 'patient_orders', 'patient_order_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format(
      'create policy tenant_isolation on public.%I as restrictive for all to public using (tenant_id = (select public.current_tenant_id())) with check (tenant_id = (select public.current_tenant_id()))', t);
    execute format('create trigger %I before update of tenant_id on public.%I for each row execute function public.forbid_tenant_change()', t || '_tenant_immutable', t);
    execute format('revoke all on public.%I from anon, authenticated, tenant_service, public', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end
$$;

commit;
