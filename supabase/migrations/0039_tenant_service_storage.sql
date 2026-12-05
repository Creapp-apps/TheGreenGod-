-- 0039: storage para el rol tenant_service (Fase 3, Task 9). Spec §6.3 y §6.4.
--
-- Spike F3-S1 (docs/superpowers/spikes/F3-S1-storage.md): la API de Storage adopta el rol del JWT. Con el token
-- tenant_service que firma el servidor (getTenantStorage en modo jwt), estas políticas exigen que la ruta esté en
-- la carpeta de la ONG del token. Hasta ahora (0031) tenant_service no tenía permisos en el esquema storage.
--
-- Qué hace:
--   1. Permisos mínimos: usage en el esquema storage y select/insert/update/delete en storage.objects.
--      NO da select en storage.buckets (el spike mostró que no hace falta): tenant_service no lista buckets.
--   2. storage_tenant_service_prefix (RESTRICTIVA, tenant_service, todas las operaciones): el primer segmento de
--      la ruta es la ONG del token (current_tenant_id(): null si falta, es inválida o la ONG está suspendida →
--      no pasa nada) y la ruta no tiene segmentos vacíos, `.` ni `..`. Igual que storage_tenant_prefix (0031)
--      para authenticated. Vale para todo bucket, también los futuros.
--   3. tenant_service_rw (PERMISIVA, tenant_service): los 5 buckets de la app, con el mismo prefijo. Sin control
--      de rol de la app: el servidor ya validó el permiso del usuario antes de llamar a getTenantStorage.
--
-- La lectura de buckets públicos por URL pública no cambia (no pasa por la RLS).
-- Reversa: bloque rollback-0039 de docs/runbooks/tenancy-rollback.md.

begin;

-- ---------- 1. permisos ----------
grant usage on schema storage to tenant_service;
grant select, insert, update, delete on storage.objects to tenant_service;

-- ---------- 2. prefijo obligatorio (restrictiva) ----------
drop policy if exists storage_tenant_service_prefix on storage.objects;
create policy storage_tenant_service_prefix on storage.objects
  as restrictive for all to tenant_service
  using (
    (storage.foldername(name))[1] = (select public.current_tenant_id())::text
    and name !~ '(^|/)\.{0,2}(/|$)'
  )
  with check (
    (storage.foldername(name))[1] = (select public.current_tenant_id())::text
    and name !~ '(^|/)\.{0,2}(/|$)'
  );

-- ---------- 3. acceso a los buckets de la app (permisiva) ----------
drop policy if exists tenant_service_rw on storage.objects;
create policy tenant_service_rw on storage.objects
  for all to tenant_service
  using (
    bucket_id in ('doctor-photos', 'strain-images', 'landing-media', 'org-documents', 'finance-receipts')
    and (storage.foldername(name))[1] = (select public.current_tenant_id())::text
  )
  with check (
    bucket_id in ('doctor-photos', 'strain-images', 'landing-media', 'org-documents', 'finance-receipts')
    and (storage.foldername(name))[1] = (select public.current_tenant_id())::text
  );

commit;
