-- 0095: forma de entrega del pedido de dispensa: retiro en la sede (por defecto) o envío a domicilio (con pago por adelantado).
alter table public.patient_orders
  add column if not exists delivery text not null default 'retiro',
  add column if not exists delivery_address text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'patient_orders_delivery_check') then
    alter table public.patient_orders add constraint patient_orders_delivery_check check (delivery in ('retiro', 'envio'));
  end if;
end $$;
