-- Finanzas del club, Fase 2: Insumos (stock) y Compras. SOLO admin.
-- Mismas reglas que 0021: RLS solo is_admin(), anon sin acceso, movimientos de stock
-- inmutables (los errores se corrigen con un ajuste) y compras transaccionales.
-- El stock NO se guarda: se calcula sumando stock_movements (vista supply_stock).

create table public.suppliers (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,
  contact    text,
  notes      text,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.supplies (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,
  unit       text not null check (unit in ('unidad','kg','g','l','ml')),
  stock_min  numeric(14,3) not null default 0 check (stock_min >= 0),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.purchases (
  id           uuid primary key default gen_random_uuid(),
  supplier_id  uuid references public.suppliers(id),
  account_id   uuid not null references public.finance_accounts(id),
  purchased_on date not null default current_date,
  total        numeric(14,2) not null check (total > 0),
  notes        text,
  -- Ruta del comprobante en el bucket privado finance-receipts.
  receipt_path text,
  movement_id  uuid not null unique references public.finance_movements(id),
  created_by   uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now()
);

create index purchases_date_idx on public.purchases(purchased_on desc, created_at desc);

create table public.purchase_items (
  id          uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases(id),
  supply_id   uuid not null references public.supplies(id),
  quantity    numeric(14,3) not null check (quantity > 0),
  unit_price  numeric(14,2) not null check (unit_price >= 0)
);

create index purchase_items_purchase_idx on public.purchase_items(purchase_id);

create table public.stock_movements (
  id          uuid primary key default gen_random_uuid(),
  supply_id   uuid not null references public.supplies(id),
  quantity    numeric(14,3) not null,
  reason      text not null check (reason in ('compra','consumo','ajuste')),
  note        text,
  occurred_on date not null default current_date,
  purchase_id uuid references public.purchases(id),
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  constraint stock_movements_sign_ck check (
    (reason = 'compra'  and quantity > 0) or
    (reason = 'consumo' and quantity < 0) or
    (reason = 'ajuste'  and quantity <> 0)
  )
);

create index stock_movements_supply_idx on public.stock_movements(supply_id, occurred_on desc, created_at desc);

create trigger stock_movements_no_update
  before update or delete on public.stock_movements
  for each row execute function public.finance_movements_immutable();

-- Las compras y sus ítems tampoco se modifican (la plata ya salió de la caja).
create trigger purchases_no_update
  before update or delete on public.purchases
  for each row execute function public.finance_movements_immutable();
create trigger purchase_items_no_update
  before update or delete on public.purchase_items
  for each row execute function public.finance_movements_immutable();

-- ── RLS: solo admin ──────────────────────────────────────────────────────────
alter table public.suppliers       enable row level security;
alter table public.supplies        enable row level security;
alter table public.purchases       enable row level security;
alter table public.purchase_items  enable row level security;
alter table public.stock_movements enable row level security;

create policy "admin_read_suppliers"   on public.suppliers for select to authenticated using (public.is_admin());
create policy "admin_insert_suppliers" on public.suppliers for insert to authenticated with check (public.is_admin());
create policy "admin_update_suppliers" on public.suppliers for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "admin_read_supplies"   on public.supplies for select to authenticated using (public.is_admin());
create policy "admin_insert_supplies" on public.supplies for insert to authenticated with check (public.is_admin());
create policy "admin_update_supplies" on public.supplies for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "admin_read_purchases"   on public.purchases for select to authenticated using (public.is_admin());
create policy "admin_insert_purchases" on public.purchases for insert to authenticated with check (public.is_admin() and created_by = auth.uid());

create policy "admin_read_purchase_items"   on public.purchase_items for select to authenticated using (public.is_admin());
create policy "admin_insert_purchase_items" on public.purchase_items for insert to authenticated with check (public.is_admin());

create policy "admin_read_stock_movements"   on public.stock_movements for select to authenticated using (public.is_admin());
create policy "admin_insert_stock_movements" on public.stock_movements for insert to authenticated with check (public.is_admin() and created_by = auth.uid());

revoke all on public.suppliers, public.supplies, public.purchases, public.purchase_items, public.stock_movements from anon;
revoke delete on public.suppliers, public.supplies, public.purchases, public.purchase_items, public.stock_movements from authenticated;

-- ── Stock actual ─────────────────────────────────────────────────────────────
create view public.supply_stock
with (security_invoker = true) as
select
  s.id,
  s.name,
  s.unit,
  s.stock_min,
  s.active,
  coalesce(sum(m.quantity), 0) as stock,
  coalesce(sum(m.quantity), 0) < s.stock_min as low
from public.supplies s
left join public.stock_movements m on m.supply_id = s.id
group by s.id;

revoke all on public.supply_stock from anon;

-- ── Registrar una compra ─────────────────────────────────────────────────────
-- p_items: [{"supply_id": uuid, "quantity": n, "unit_price": n}, ...]
-- Crea: egreso en caja (categoría Insumos) + compra + ítems + entradas de stock.
create or replace function public.finance_register_purchase(
  p_supplier     uuid,
  p_account      uuid,
  p_purchased_on date,
  p_notes        text,
  p_items        jsonb,
  p_receipt_path text
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_total    numeric(14,2);
  v_cat      uuid;
  v_mov      uuid;
  v_purchase uuid := gen_random_uuid();
  v_date     date := coalesce(p_purchased_on, current_date);
  v_item     jsonb;
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'no_items' using errcode = 'P0001';
  end if;

  select round(sum((i->>'quantity')::numeric * (i->>'unit_price')::numeric), 2)
    into v_total
    from jsonb_array_elements(p_items) i;
  if v_total is null or v_total <= 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;

  select id into v_cat from public.finance_categories where kind = 'egreso' and name = 'Insumos';

  insert into public.finance_movements (account_id, kind, amount, category_id, occurred_on, description, created_by)
  values (p_account, 'egreso', v_total, v_cat, v_date, coalesce(nullif(p_notes, ''), 'Compra de insumos'), auth.uid())
  returning id into v_mov;

  insert into public.purchases (id, supplier_id, account_id, purchased_on, total, notes, receipt_path, movement_id, created_by)
  values (v_purchase, p_supplier, p_account, v_date, v_total, nullif(p_notes, ''), p_receipt_path, v_mov, auth.uid());

  for v_item in select * from jsonb_array_elements(p_items) loop
    insert into public.purchase_items (purchase_id, supply_id, quantity, unit_price)
    values (v_purchase, (v_item->>'supply_id')::uuid, (v_item->>'quantity')::numeric, (v_item->>'unit_price')::numeric);

    insert into public.stock_movements (supply_id, quantity, reason, note, occurred_on, purchase_id, created_by)
    values ((v_item->>'supply_id')::uuid, (v_item->>'quantity')::numeric, 'compra', null, v_date, v_purchase, auth.uid());
  end loop;

  return v_purchase;
end;
$$;

revoke execute on function public.finance_register_purchase(uuid, uuid, date, text, jsonb, text) from public, anon;
grant execute on function public.finance_register_purchase(uuid, uuid, date, text, jsonb, text) to authenticated;

-- Bucket privado de comprobantes: sin policies, solo service_role (el servidor valida
-- que sea admin y entrega URLs firmadas de corta duración).
insert into storage.buckets (id, name, public)
values ('finance-receipts', 'finance-receipts', false)
on conflict (id) do nothing;
