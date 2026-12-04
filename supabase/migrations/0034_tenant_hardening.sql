-- 0034: endurecimiento que pidió la revisión final de la Fase 1.
--
-- 1. sole_active_tenant(): antes contaba solo las ONG `active`. Con TGG activa y una segunda ONG en
--    `provisioning` o `suspended`, devolvía TGG y el fallback (tenant_default_fallback) metía en TGG, sin avisar,
--    todo insert de service_role sin tenant_id. Ahora devuelve TGG solo si es la ÚNICA ONG no cancelada y está
--    activa. Con cualquier otra ONG viva (en cualquier estado salvo `cancelled`) devuelve null y el insert falla
--    cerrado ("tenant_id requerido"). Una ONG `cancelled` no cuenta. Firma, permisos y definer no cambian.
--    Tests: tenancy-core.db.test.ts ("fallback bajo roles reales").
-- 2. next_tenant_counter(text): ya no es ejecutable por `authenticated` (la app no la usa; los tickets salen del
--    trigger assign_ticket_number). Queda para postgres y service_role.
-- 3. Default privileges: las funciones nuevas que cree `postgres` en public ya no quedan ejecutables por
--    `authenticated` por defecto. Cada función que la app necesite por la API lleva su GRANT explícito (las
--    actuales ya lo tienen: la guardia las compara con supabase/tests/isolation/exec.allowlist.json).
--    Los default privileges de supabase_admin no se pueden cambiar desde acá (sin permiso).
--
-- Reversa: bloque `rollback-0034` en docs/runbooks/tenancy-rollback.md.

begin;

create or replace function public.sole_active_tenant()
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select t.id from public.tenants t
  where t.status = 'active'
    and (select count(*) from public.tenants a where a.status <> 'cancelled') = 1
$$;

revoke execute on function public.next_tenant_counter(text) from authenticated;

alter default privileges for role postgres in schema public revoke execute on functions from authenticated;

commit;
