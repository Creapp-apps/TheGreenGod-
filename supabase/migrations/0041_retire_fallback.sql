-- 0041: se retira el fallback de ONG única (Fase 3, Task 19). Arrastre de F1/F2 (spec §6.2, §6.3).
--
-- Qué se borra:
--   1. Los triggers `<tabla>_tenant_default` (0027 en cada tabla de negocio, 0035 en tenant_users) y su función
--      tenant_default_fallback(). Completaban tenant_id con current_tenant_id() y, si no había, con la única ONG
--      viva (sole_active_tenant). Desde la Fase 3 todo el código pone tenant_id:
--        - getTenantDb lo pone en cada fila (los dos planes);
--        - el cliente de sesión (authenticated) y tenant_service lo toman del default de la columna,
--          `default public.current_tenant_id()`, que no cambia;
--        - el cliente de plataforma (service_role) lo pone siempre a mano (identity, create-admin).
--      Sin el trigger, un insert de service_role sin tenant_id falla por NOT NULL (no cae en ninguna ONG).
--   2. La función sole_active_tenant(): la usaba solo el trigger.
--   3. La política public_read_published_strains (0017, anon lee variedades publicadas). anon no tiene ningún
--      privilegio sobre public desde 0029, así que no se usaba: el sitio público lee con getTenantDb.
--
-- Qué no cambia: el default `current_tenant_id()` de tenant_id, los triggers `<tabla>_tenant_immutable` y la
-- numeración de tickets (assign_ticket_number lee new.tenant_id, que ya trae el default o el valor dado).
--
-- Reversa: bloque `rollback-0041` en docs/runbooks/tenancy-rollback.md. Con 0041 aplicada no se puede volver a un
-- código anterior a la Fase 3 sin revertirla antes (ese código inserta sin tenant_id y fallaría).

begin;

do $$
declare
  r record;
begin
  for r in
    select c.relname as tbl, t.tgname as trg
    from pg_trigger t join pg_class c on c.oid = t.tgrelid
    where not t.tgisinternal and t.tgfoid = 'public.tenant_default_fallback()'::regprocedure
    order by 1
  loop
    execute format('drop trigger %I on public.%I', r.trg, r.tbl);
  end loop;
end
$$;

drop function public.tenant_default_fallback();
drop function public.sole_active_tenant();
drop policy public_read_published_strains on public.strains;

commit;
