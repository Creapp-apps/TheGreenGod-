-- 0093: nuevo estado «en_camino» entre «preparado» y «entregado» en los pedidos de dispensa.
do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'public.patient_orders'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%status%' loop
    execute format('alter table public.patient_orders drop constraint %I', c);
  end loop;
end $$;
alter table public.patient_orders add constraint patient_orders_status_check
  check (status in ('borrador', 'pago_por_verificar', 'pago_verificado', 'preparado', 'en_camino', 'entregado', 'rechazado'));
