-- 0101: libro contable único (módulo contable, fase 1).
-- Extiende finance_accounts / finance_movements con canal, origen y jurisdicción, y suma imputación contable,
-- donaciones y conciliación de extractos. Solo suma (más soltar la unicidad de la caja por tipo: ahora una ONG puede
-- tener, por ejemplo, MercadoPago digital y MercadoPago sede). Las cuentas y categorías NO se siembran para las ONG
-- nuevas: se crean desde Finanzas → Cuentas y a demanda, como el resto del módulo.
-- Tablas nuevas: solo se llegan por tenant_service/service_role (tenant_isolation restrictiva, tenant_id inmutable).
-- Reversa: bloque `rollback-0101` en docs/runbooks/tenancy-rollback.md.

begin;

-- ── Cuentas: canal e institución ─────────────────────────────────────────────
alter table public.finance_accounts drop constraint if exists finance_accounts_kind_key;
alter table public.finance_accounts
  add column if not exists channel text check (channel in ('digital', 'sede')),
  add column if not exists institution text,
  add column if not exists active boolean not null default true;
-- Las cajas existentes: efectivo se cobra en sede, banco y MercadoPago por transferencia.
update public.finance_accounts set channel = case kind when 'efectivo' then 'sede' else 'digital' end where channel is null;

-- ── Plan de cuentas (imputación contable) ────────────────────────────────────
create table public.accounting_accounts (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  code       text not null check (length(code) between 1 and 20),
  name       text not null check (length(name) between 1 and 120),
  kind       text not null check (kind in ('ingreso', 'egreso', 'otro')),
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id, code)
);

alter table public.finance_categories add column if not exists accounting_account_id uuid references public.accounting_accounts (id) on delete set null;

-- ── Movimientos: origen, medio, canal, jurisdicción, imputación ──────────────
-- Siguen inmutables (el trigger solo frena update/delete): estas columnas se escriben en el insert.
alter table public.finance_movements
  add column if not exists source_type text check (source_type in ('pedido', 'cuota', 'canon', 'donacion', 'compra', 'manual', 'extracto', 'reversa')),
  add column if not exists source_id uuid,
  add column if not exists payment_method text check (payment_method in ('transferencia', 'efectivo', 'mercadopago_qr', 'otro')),
  add column if not exists delivery_mode text check (delivery_mode in ('envio', 'retiro')),
  add column if not exists received_by uuid,
  add column if not exists channel text check (channel in ('digital', 'sede')),
  add column if not exists province text,
  add column if not exists locality text,
  add column if not exists accounting_account_id uuid references public.accounting_accounts (id) on delete set null;

-- Un origen no genera dos movimientos (idempotencia de pedidos, donaciones, etc.). Las reversas apuntan al original
-- en source_id y son una por original.
create unique index finance_movements_source_uidx on public.finance_movements (tenant_id, source_type, source_id)
  where source_id is not null;
create index finance_movements_tenant_date_idx on public.finance_movements (tenant_id, occurred_on desc);

-- ── Donaciones ───────────────────────────────────────────────────────────────
create table public.donations (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  donor_member_id uuid references public.members (id) on delete set null,
  donor_name      text not null check (length(donor_name) between 1 and 160),
  donor_dni_cuit  text,
  amount          numeric(14, 2) not null check (amount > 0),
  campaign        text,
  receipt_number  integer not null,
  movement_id     uuid not null unique references public.finance_movements (id),
  created_by      uuid,
  created_at      timestamptz not null default now(),
  unique (tenant_id, receipt_number)
);
create index donations_created_idx on public.donations (tenant_id, created_at desc);

-- ── Extractos y conciliación ─────────────────────────────────────────────────
create table public.statement_imports (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  account_id  uuid not null references public.finance_accounts (id),
  filename    text not null,
  imported_by uuid,
  created_at  timestamptz not null default now()
);

create table public.statement_lines (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  import_id   uuid not null references public.statement_imports (id) on delete cascade,
  account_id  uuid not null references public.finance_accounts (id),
  occurred_on date not null,
  description text not null default '',
  -- Con signo: ingreso > 0, egreso < 0.
  amount      numeric(14, 2) not null check (amount <> 0),
  reference   text,
  line_hash   text not null,
  unique (tenant_id, account_id, line_hash)
);
create index statement_lines_account_idx on public.statement_lines (tenant_id, account_id, occurred_on desc);

create table public.reconciliations (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  line_id       uuid not null unique references public.statement_lines (id) on delete cascade,
  movement_id   uuid not null unique references public.finance_movements (id),
  reconciled_by uuid,
  reconciled_at timestamptz not null default now()
);

do $$
declare
  t text;
begin
  foreach t in array array['accounting_accounts', 'donations', 'statement_imports', 'statement_lines', 'reconciliations'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format(
      'create policy tenant_isolation on public.%I as restrictive for all to public using (tenant_id = (select public.current_tenant_id())) with check (tenant_id = (select public.current_tenant_id()))', t);
    execute format('create trigger %I before update of tenant_id on public.%I for each row execute function public.forbid_tenant_change()', t || '_tenant_immutable', t);
    execute format('revoke all on public.%I from anon, authenticated, public', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end
$$;

-- tenant_service no recibe nada acá: sus privilegios los da la migración generada (scripts/gen-tenant-service-trim.ts)
-- cuando el código use cada tabla.
revoke all on public.accounting_accounts, public.donations, public.statement_imports, public.statement_lines, public.reconciliations from tenant_service;

commit;
