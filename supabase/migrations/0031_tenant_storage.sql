-- 0031: storage aislado por ONG (Fase 1, Task 7). Spec §6.4, §12.7 y §14.
--
-- Convención: toda ruta de objeto empieza con `<tenant_id>/…` (ver src/lib/tenant/constants.ts → tenantPath).
--
-- Estado de partida: storage.objects tenía RLS activada y NINGUNA política. Todo el acceso lo hace el servidor
-- con service_role (bypassa RLS) tras validar el rol de la app; eso no cambia en esta migración.
--
-- Qué hace:
--   1. Corta si hay objetos sin prefijo de ONG (ver "Datos" abajo): nunca deja archivos huérfanos.
--   2. Políticas sobre storage.objects:
--      - storage_tenant_prefix (RESTRICTIVA, authenticated, todas las operaciones): el primer segmento de la
--        ruta debe ser la ONG del token (current_tenant_id(): null si falta, es inválida o la ONG está
--        suspendida → no pasa nada) y la ruta no puede tener segmentos vacíos, `.` ni `..`. Vale para TODO
--        bucket, también los que se creen después: una política permisiva futura sin prefijo no cruza de ONG.
--      - storage_no_anon (RESTRICTIVA, anon): anon no ve ni escribe filas de storage.objects (sin listado).
--        La lectura por URL pública de los buckets públicos no pasa por RLS y sigue funcionando.
--      - <bucket>_tenant_rw (PERMISIVA, authenticated, una por bucket): mismo prefijo + el rol de la app que hoy
--        gestiona ese bucket (mismo criterio que src/lib/auth/permissions.ts):
--          doctor-photos    → is_admin()          (medicos.gestionar: presidente)
--          strain-images    → can_front_office()  (catalogo: presidente, administración)
--          landing-media    → is_admin()          (ajustes: presidente)
--          org-documents    → is_admin()          (ajustes: presidente)
--          finance-receipts → can_finance()       (finanzas: presidente, tesorería)
--      tenant_service no tiene privilegios en el esquema storage: con ese JWT la API de Storage no opera
--      (el servidor usa service_role / URL firmadas generadas para la ONG).
--   3. Datos de The Green God: antepone `<TGG>/` a las rutas guardadas (idempotente, sin duplicar el prefijo):
--        doctors.avatar_url, strains.image_url (URL pública), org_documents.file_path, purchases.receipt_path
--        y las URL del JSON business_settings['landing_media'].
--
-- Datos en storage (archivos físicos): renombrar la fila de storage.objects con SQL NO mueve el archivo
-- (en Supabase la clave física sale del nombre al momento de subir): el objeto quedaría roto. Por eso esta
-- migración NO renombra filas de storage.objects: si encuentra objetos de los 5 buckets cuya primera carpeta no
-- es una ONG, aborta. En un proyecto con archivos reales, primero se corre el movimiento por la API de
-- Storage (docs/runbooks/storage-prefijo-ong.md: `move` copia el archivo y actualiza la fila) y después se
-- aplica esta migración. En local no hay archivos: el paso es un no-op.

begin;

-- ---------- 1. sin objetos sin prefijo ----------
do $$
declare
  n bigint;
begin
  select count(*) into n
  from storage.objects o
  where o.bucket_id in ('doctor-photos', 'strain-images', 'landing-media', 'org-documents', 'finance-receipts')
    and split_part(o.name, '/', 1) not in (select t.id::text from public.tenants t);
  if n > 0 then
    raise exception '0031: hay % objeto(s) de storage sin prefijo de ONG. Movelos primero con docs/runbooks/storage-prefijo-ong.md', n;
  end if;
end
$$;

-- ---------- 2. políticas ----------
drop policy if exists storage_tenant_prefix on storage.objects;
create policy storage_tenant_prefix on storage.objects
  as restrictive for all to authenticated
  using (
    (storage.foldername(name))[1] = (select public.current_tenant_id())::text
    and name !~ '(^|/)\.{0,2}(/|$)'
  )
  with check (
    (storage.foldername(name))[1] = (select public.current_tenant_id())::text
    and name !~ '(^|/)\.{0,2}(/|$)'
  );

drop policy if exists storage_no_anon on storage.objects;
create policy storage_no_anon on storage.objects
  as restrictive for all to anon
  using (false)
  with check (false);

drop policy if exists doctor_photos_tenant_rw on storage.objects;
create policy doctor_photos_tenant_rw on storage.objects
  for all to authenticated
  using (bucket_id = 'doctor-photos' and (storage.foldername(name))[1] = (select public.current_tenant_id())::text and (select public.is_admin()))
  with check (bucket_id = 'doctor-photos' and (storage.foldername(name))[1] = (select public.current_tenant_id())::text and (select public.is_admin()));

drop policy if exists strain_images_tenant_rw on storage.objects;
create policy strain_images_tenant_rw on storage.objects
  for all to authenticated
  using (bucket_id = 'strain-images' and (storage.foldername(name))[1] = (select public.current_tenant_id())::text and (select public.can_front_office()))
  with check (bucket_id = 'strain-images' and (storage.foldername(name))[1] = (select public.current_tenant_id())::text and (select public.can_front_office()));

drop policy if exists landing_media_tenant_rw on storage.objects;
create policy landing_media_tenant_rw on storage.objects
  for all to authenticated
  using (bucket_id = 'landing-media' and (storage.foldername(name))[1] = (select public.current_tenant_id())::text and (select public.is_admin()))
  with check (bucket_id = 'landing-media' and (storage.foldername(name))[1] = (select public.current_tenant_id())::text and (select public.is_admin()));

drop policy if exists org_documents_tenant_rw on storage.objects;
create policy org_documents_tenant_rw on storage.objects
  for all to authenticated
  using (bucket_id = 'org-documents' and (storage.foldername(name))[1] = (select public.current_tenant_id())::text and (select public.is_admin()))
  with check (bucket_id = 'org-documents' and (storage.foldername(name))[1] = (select public.current_tenant_id())::text and (select public.is_admin()));

drop policy if exists finance_receipts_tenant_rw on storage.objects;
create policy finance_receipts_tenant_rw on storage.objects
  for all to authenticated
  using (bucket_id = 'finance-receipts' and (storage.foldername(name))[1] = (select public.current_tenant_id())::text and (select public.can_finance()))
  with check (bucket_id = 'finance-receipts' and (storage.foldername(name))[1] = (select public.current_tenant_id())::text and (select public.can_finance()));

-- ---------- 3. rutas guardadas de The Green God ----------
-- URL públicas: .../object/public/<bucket>/<ruta> → .../object/public/<bucket>/<TGG>/<ruta>
update public.doctors
set avatar_url = replace(avatar_url, '/object/public/doctor-photos/', '/object/public/doctor-photos/00000000-0000-4000-8000-000000000001/')
where tenant_id = '00000000-0000-4000-8000-000000000001'
  and avatar_url like '%/object/public/doctor-photos/%'
  and avatar_url not like '%/object/public/doctor-photos/00000000-0000-4000-8000-000000000001/%';

update public.strains
set image_url = replace(image_url, '/object/public/strain-images/', '/object/public/strain-images/00000000-0000-4000-8000-000000000001/')
where tenant_id = '00000000-0000-4000-8000-000000000001'
  and image_url like '%/object/public/strain-images/%'
  and image_url not like '%/object/public/strain-images/00000000-0000-4000-8000-000000000001/%';

-- JSON de la portada: solo las URL de nuestro bucket que todavía no llevan el prefijo (lookahead negativo).
update public.business_settings
set value = regexp_replace(
      value::text,
      '/object/public/landing-media/(?!00000000-0000-4000-8000-000000000001/)',
      '/object/public/landing-media/00000000-0000-4000-8000-000000000001/',
      'g'
    )::jsonb
where tenant_id = '00000000-0000-4000-8000-000000000001'
  and key = 'landing_media'
  and value::text ~ '/object/public/landing-media/(?!00000000-0000-4000-8000-000000000001/)';

-- Rutas relativas al bucket (privados).
update public.org_documents
set file_path = '00000000-0000-4000-8000-000000000001/' || file_path
where tenant_id = '00000000-0000-4000-8000-000000000001'
  and file_path not like '00000000-0000-4000-8000-000000000001/%';

-- purchases es inmutable (trigger purchases_no_update): se suspende solo para corregir la ruta del comprobante.
alter table public.purchases disable trigger purchases_no_update;
update public.purchases
set receipt_path = '00000000-0000-4000-8000-000000000001/' || receipt_path
where tenant_id = '00000000-0000-4000-8000-000000000001'
  and receipt_path is not null
  and receipt_path not like '00000000-0000-4000-8000-000000000001/%';
alter table public.purchases enable trigger purchases_no_update;

commit;
