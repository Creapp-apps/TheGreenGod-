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
--   4. CHECK en cada columna que guarda una ruta o URL de storage: la carpeta tiene que ser la ONG de la fila
--      (el servidor firma/borra con service_role la ruta guardada; una ruta ajena abriría un archivo de otra ONG).
--      finance_register_purchase (invoker) rechaza un p_receipt_path fuera de la carpeta de la ONG del token.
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

-- ---------- 4. las rutas guardadas son siempre de la ONG de la fila ----------
-- NOT VALID + VALIDATE: no bloquea escrituras mientras revisa las filas existentes (ya corregidas en el paso 3).
alter table public.org_documents
  add constraint org_documents_path_tenant
  check (split_part(file_path, '/', 1) = tenant_id::text) not valid;
alter table public.org_documents validate constraint org_documents_path_tenant;

alter table public.purchases
  add constraint purchases_receipt_path_tenant
  check (receipt_path is null or split_part(receipt_path, '/', 1) = tenant_id::text) not valid;
alter table public.purchases validate constraint purchases_receipt_path_tenant;

-- URL públicas: si apuntan a nuestro bucket, la carpeta tiene que ser la ONG de la fila y sin `..`.
alter table public.doctors
  add constraint doctors_avatar_url_tenant
  check (
    avatar_url is null
    or position('/object/public/doctor-photos/' in avatar_url) = 0
    or (avatar_url like '%/object/public/doctor-photos/' || tenant_id::text || '/%' and avatar_url not like '%/../%')
  ) not valid;
alter table public.doctors validate constraint doctors_avatar_url_tenant;

alter table public.strains
  add constraint strains_image_url_tenant
  check (
    image_url is null
    or position('/object/public/strain-images/' in image_url) = 0
    or (image_url like '%/object/public/strain-images/' || tenant_id::text || '/%' and image_url not like '%/../%')
  ) not valid;
alter table public.strains validate constraint strains_image_url_tenant;

-- JSON de la portada: ninguna URL de landing-media fuera de la carpeta de la ONG de la fila.
alter table public.business_settings
  add constraint business_settings_landing_media_tenant
  check (
    key <> 'landing_media'
    or (
      value::text !~ ('/object/public/landing-media/(?!' || tenant_id::text || '/)')
      and value::text !~ '/object/public/landing-media/[^"]*/\.\./'
    )
  ) not valid;
alter table public.business_settings validate constraint business_settings_landing_media_tenant;

-- Comprobantes: misma regla en la RPC (invoker; resto idéntico a 0030, misma firma y search_path).
create or replace function public.finance_register_purchase(
  p_supplier uuid,
  p_account uuid,
  p_purchased_on date,
  p_notes text,
  p_items jsonb,
  p_receipt_path text
)
returns uuid
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_tenant   uuid := public.current_tenant_id();
  v_total    numeric(14,2);
  v_cat      uuid;
  v_mov      uuid;
  v_purchase uuid := gen_random_uuid();
  v_date     date := coalesce(p_purchased_on, current_date);
  v_item     jsonb;
begin
  if v_tenant is null then
    raise exception 'tenant_requerido' using errcode = '42501';
  end if;
  if not public.can_finance() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- el comprobante tiene que estar en la carpeta de la ONG (si no, el servidor firmaría un archivo ajeno)
  if p_receipt_path is not null and split_part(p_receipt_path, '/', 1) <> v_tenant::text then
    raise exception 'receipt_path_invalid' using errcode = '42501';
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

  -- cada id recibido tiene que ser de la ONG actual; mismo error si no existe o es de otra ONG
  if p_supplier is not null and not exists (select 1 from public.suppliers where id = p_supplier and tenant_id = v_tenant) then
    raise exception 'supplier_not_found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.finance_accounts where id = p_account and tenant_id = v_tenant) then
    raise exception 'account_not_found' using errcode = 'P0002';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) i
    where not exists (
      select 1 from public.supplies s
      where s.id = nullif(i->>'supply_id', '')::uuid and s.tenant_id = v_tenant
    )
  ) then
    raise exception 'supply_not_found' using errcode = 'P0002';
  end if;

  select id into v_cat from public.finance_categories
   where tenant_id = v_tenant and kind = 'egreso' and name = 'Insumos';

  insert into public.finance_movements (tenant_id, account_id, kind, amount, category_id, occurred_on, description, created_by)
  values (v_tenant, p_account, 'egreso', v_total, v_cat, v_date, coalesce(nullif(p_notes, ''), 'Compra de insumos'), auth.uid())
  returning id into v_mov;

  insert into public.purchases (tenant_id, id, supplier_id, account_id, purchased_on, total, notes, receipt_path, movement_id, created_by)
  values (v_tenant, v_purchase, p_supplier, p_account, v_date, v_total, nullif(p_notes, ''), p_receipt_path, v_mov, auth.uid());

  for v_item in select * from jsonb_array_elements(p_items) loop
    insert into public.purchase_items (tenant_id, purchase_id, supply_id, quantity, unit_price)
    values (v_tenant, v_purchase, (v_item->>'supply_id')::uuid, (v_item->>'quantity')::numeric, (v_item->>'unit_price')::numeric);

    insert into public.stock_movements (tenant_id, supply_id, quantity, reason, note, occurred_on, purchase_id, created_by)
    values (v_tenant, (v_item->>'supply_id')::uuid, (v_item->>'quantity')::numeric, 'compra', null, v_date, v_purchase, auth.uid());
  end loop;

  return v_purchase;
end;
$$;

commit;
