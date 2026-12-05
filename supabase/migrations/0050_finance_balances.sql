-- MiONG Fase 7, Task 1 (parte 2): saldos por caja calculados en SQL.
--
-- finance_account_balances(): una fila por caja visible, con opening_balance + sum(ingresos − egresos). Security INVOKER:
-- la RLS de la ONG (y el rol que llama) filtra sola, así que no recibe tenant. Reemplaza la suma en JS que traía todos los
-- movimientos. La vista del mismo nombre (0021) queda como está.
--
-- Solo suma. Reversa: bloque `rollback-0050`.

begin;

create or replace function public.finance_account_balances()
returns table (account_id uuid, balance numeric)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select a.id, a.opening_balance + coalesce(sum(case m.kind when 'ingreso' then m.amount else -m.amount end), 0)
  from public.finance_accounts a
  left join public.finance_movements m on m.account_id = a.id
  group by a.id;
$$;

revoke execute on function public.finance_account_balances() from public, anon;
grant execute on function public.finance_account_balances() to authenticated, tenant_service;

commit;
