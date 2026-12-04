-- 0033: correcciones que reveló la suite de aislamiento completa (Fase 1, Task 9).
--
-- next_tenant_counter(p_key) se puede llamar por la API (/rpc) desde cualquier usuario autenticado, incluso un
-- paciente. Comparte la tabla tenant_counters con assign_ticket_number(), que numera las dispensas con la clave
-- 'ticket'. Un paciente podía llamar next_tenant_counter('ticket') y consumir números de ticket de su ONG: la
-- numeración quedaba con huecos (spec §12.3: "sin saltos"). No cruza ONG (cuenta en la del token), pero rompe la
-- integridad de la numeración.
-- Corrección mínima: la clave 'ticket' queda reservada para el trigger. Firma, permisos y comportamiento del resto
-- de las claves no cambian. Test: edge.db.test.ts ("next_tenant_counter no puede consumir números de ticket").
-- Reversa: volver a crear la función como en 0026 (sin el chequeo de la clave).

begin;

create or replace function public.next_tenant_counter(p_key text)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  tid uuid := public.current_tenant_id();
  v bigint;
begin
  if tid is null then
    raise exception 'tenant requerido';
  end if;
  if p_key = 'ticket' then
    raise exception 'clave reservada: ticket' using errcode = '42501';
  end if;
  insert into public.tenant_counters as c (tenant_id, key, value)
  values (tid, p_key, 1)
  on conflict (tenant_id, key) do update set value = c.value + 1
  returning c.value into v;
  return v;
end
$$;

commit;
