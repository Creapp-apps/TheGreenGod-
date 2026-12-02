-- Finanzas del club, Fase 1: Caja y cuotas de socios. SOLO admin.
--
-- Reglas:
--  * Todas las tablas: RLS activo y policies solo para is_admin() (definida en 0002).
--    anon no tiene ningún acceso (se revoca explícito: 0011 le dio DML por default).
--  * Los movimientos de caja son INMUTABLES: sin policies de update/delete y con un
--    trigger que lo impide también a service_role. Un error se corrige con un ajuste.
--  * Las operaciones de varias tablas (transferencia, pago de cuota) son funciones
--    SECURITY INVOKER (RLS sigue aplicando) y transaccionales: o entra todo o nada.

-- ── Cajas ────────────────────────────────────────────────────────────────────
create table public.finance_accounts (
  id              uuid primary key default gen_random_uuid(),
  name            text not null unique,
  kind            text not null unique check (kind in ('efectivo','banco','mercadopago')),
  opening_balance numeric(14,2) not null default 0,
  created_at      timestamptz not null default now()
);

insert into public.finance_accounts (name, kind) values
  ('Efectivo', 'efectivo'),
  ('Banco', 'banco'),
  ('MercadoPago', 'mercadopago');

-- ── Categorías ───────────────────────────────────────────────────────────────
create table public.finance_categories (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  kind       text not null check (kind in ('ingreso','egreso')),
  -- system: las usa el código (cuotas, ajustes, insumos); no se pueden desactivar.
  system     boolean not null default false,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  unique (kind, name)
);

insert into public.finance_categories (name, kind, system) values
  ('Cuotas de socios', 'ingreso', true),
  ('Ajuste (+)',       'ingreso', true),
  ('Otros ingresos',   'ingreso', false),
  ('Insumos',          'egreso',  true),
  ('Ajuste (−)',       'egreso',  true),
  ('Alquiler',         'egreso',  false),
  ('Servicios',        'egreso',  false),
  ('Honorarios',       'egreso',  false),
  ('Otros egresos',    'egreso',  false);

-- ── Movimientos ──────────────────────────────────────────────────────────────
-- amount siempre > 0; el signo lo da kind. Una transferencia entre cajas son dos filas
-- (egreso en origen + ingreso en destino) con el mismo transfer_group_id y sin categoría.
create table public.finance_movements (
  id                uuid primary key default gen_random_uuid(),
  account_id        uuid not null references public.finance_accounts(id),
  kind              text not null check (kind in ('ingreso','egreso')),
  amount            numeric(14,2) not null check (amount > 0),
  category_id       uuid references public.finance_categories(id),
  occurred_on       date not null default current_date,
  description       text,
  member_id         uuid references public.members(id),
  transfer_group_id uuid,
  created_by        uuid references public.profiles(id) on delete set null,
  created_at        timestamptz not null default now(),
  constraint finance_movements_category_ck
    check (transfer_group_id is not null or category_id is not null)
);

create index finance_movements_account_date_idx on public.finance_movements(account_id, occurred_on desc);
create index finance_movements_date_idx on public.finance_movements(occurred_on desc, created_at desc);
create index finance_movements_member_idx on public.finance_movements(member_id) where member_id is not null;
create index finance_movements_transfer_idx on public.finance_movements(transfer_group_id) where transfer_group_id is not null;

create or replace function public.finance_movements_immutable()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Los movimientos de caja no se editan ni se borran: cargá un ajuste.'
    using errcode = '42501';
end;
$$;

create trigger finance_movements_no_update
  before update or delete on public.finance_movements
  for each row execute function public.finance_movements_immutable();

-- ── Pagos de cuotas ──────────────────────────────────────────────────────────
create table public.member_payments (
  id          uuid primary key default gen_random_uuid(),
  member_id   uuid not null references public.members(id),
  period      text not null check (period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  amount      numeric(14,2) not null check (amount > 0),
  movement_id uuid not null unique references public.finance_movements(id),
  paid_on     date not null default current_date,
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  -- Un solo pago por socio y mes.
  unique (member_id, period)
);

create index member_payments_period_idx on public.member_payments(period);

-- ── RLS: solo admin ──────────────────────────────────────────────────────────
alter table public.finance_accounts   enable row level security;
alter table public.finance_categories enable row level security;
alter table public.finance_movements  enable row level security;
alter table public.member_payments    enable row level security;

create policy "admin_read_finance_accounts"   on public.finance_accounts   for select to authenticated using (public.is_admin());
create policy "admin_update_finance_accounts" on public.finance_accounts   for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "admin_read_finance_categories"   on public.finance_categories for select to authenticated using (public.is_admin());
create policy "admin_insert_finance_categories" on public.finance_categories for insert to authenticated with check (public.is_admin());
create policy "admin_update_finance_categories" on public.finance_categories for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "admin_read_finance_movements"   on public.finance_movements for select to authenticated using (public.is_admin());
create policy "admin_insert_finance_movements" on public.finance_movements for insert to authenticated with check (public.is_admin() and created_by = auth.uid());

create policy "admin_read_member_payments"   on public.member_payments for select to authenticated using (public.is_admin());
create policy "admin_insert_member_payments" on public.member_payments for insert to authenticated with check (public.is_admin() and created_by = auth.uid());

-- anon: nada. authenticated: solo lo que las policies permiten (sin delete en ninguna).
revoke all on public.finance_accounts, public.finance_categories, public.finance_movements, public.member_payments from anon;
revoke delete on public.finance_accounts, public.finance_categories, public.finance_movements, public.member_payments from authenticated;

-- ── Saldos por caja ──────────────────────────────────────────────────────────
create view public.finance_account_balances
with (security_invoker = true) as
select
  a.id,
  a.name,
  a.kind,
  a.opening_balance,
  a.opening_balance + coalesce(sum(case m.kind when 'ingreso' then m.amount else -m.amount end), 0) as balance
from public.finance_accounts a
left join public.finance_movements m on m.account_id = a.id
group by a.id;

revoke all on public.finance_account_balances from anon;

-- ── Transferencia entre cajas ────────────────────────────────────────────────
create or replace function public.finance_transfer(
  p_from        uuid,
  p_to          uuid,
  p_amount      numeric,
  p_occurred_on date,
  p_description text
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_group uuid := gen_random_uuid();
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_from = p_to then
    raise exception 'same_account' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;

  insert into public.finance_movements (account_id, kind, amount, occurred_on, description, transfer_group_id, created_by)
  values (p_from, 'egreso', p_amount, coalesce(p_occurred_on, current_date), p_description, v_group, auth.uid());

  insert into public.finance_movements (account_id, kind, amount, occurred_on, description, transfer_group_id, created_by)
  values (p_to, 'ingreso', p_amount, coalesce(p_occurred_on, current_date), p_description, v_group, auth.uid());

  return v_group;
end;
$$;

-- ── Registrar el pago de una cuota ───────────────────────────────────────────
-- Crea el ingreso en caja, el pago del período y adelanta el vencimiento del socio.
-- Si el período ya está pagado, falla con unique_violation (23505) y no deja nada a medias.
create or replace function public.finance_register_member_payment(
  p_member_id uuid,
  p_period    text,
  p_account   uuid,
  p_amount    numeric,
  p_paid_on   date,
  p_note      text
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_cat      uuid;
  v_mov      uuid;
  v_paid_on  date := coalesce(p_paid_on, current_date);
  v_due      date;
  v_new_due  date;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;
  if p_period !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'invalid_period' using errcode = 'P0001';
  end if;

  select id into v_cat from public.finance_categories
   where kind = 'ingreso' and name = 'Cuotas de socios';

  select next_due_date into v_due from public.members where id = p_member_id for update;
  if not found then
    raise exception 'member_not_found' using errcode = 'P0002';
  end if;

  insert into public.finance_movements (account_id, kind, amount, category_id, occurred_on, description, member_id, created_by)
  values (p_account, 'ingreso', p_amount, v_cat, v_paid_on, coalesce(nullif(p_note, ''), 'Cuota ' || p_period), p_member_id, auth.uid())
  returning id into v_mov;

  insert into public.member_payments (member_id, period, amount, movement_id, paid_on, created_by)
  values (p_member_id, p_period, p_amount, v_mov, v_paid_on, auth.uid());

  -- Próximo vencimiento: primer día del mes siguiente al período, conservando el día
  -- del vencimiento actual (tope 28). Solo avanza; cargar un mes viejo no lo retrasa.
  v_new_due := (to_date(p_period || '-01', 'YYYY-MM-DD') + interval '1 month')::date
               + (least(coalesce(extract(day from v_due)::int, 1), 28) - 1);

  update public.members
     set last_payment_at = greatest(coalesce(last_payment_at, 'epoch'::timestamptz), v_paid_on::timestamptz),
         next_due_date   = case when v_due is null or v_new_due > v_due then v_new_due else v_due end
   where id = p_member_id;

  return v_mov;
end;
$$;

revoke execute on function public.finance_transfer(uuid, uuid, numeric, date, text) from public, anon;
revoke execute on function public.finance_register_member_payment(uuid, text, uuid, numeric, date, text) from public, anon;
grant execute on function public.finance_transfer(uuid, uuid, numeric, date, text) to authenticated;
grant execute on function public.finance_register_member_payment(uuid, text, uuid, numeric, date, text) to authenticated;
