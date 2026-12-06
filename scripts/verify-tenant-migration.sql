-- Verificación de integridad de la migración multi-ONG (0026–0042). SOLO LECTURA.
--
-- Uso (base local):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 < scripts/verify-tenant-migration.sql
-- Con conteos esperados por tabla (JSON {"tabla": filas, ...}, p. ej. los tomados antes de migrar):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -v expected='{"contacts": 3}' < scripts/verify-tenant-migration.sql
--
-- Salida: una línea por control, "PASS", "FAIL" o "INFO", y al final RESULTADO. Si hay algún FAIL el script
-- termina con error (psql sale con código distinto de 0 si se usa ON_ERROR_STOP=1).
-- Todo corre dentro de una transacción READ ONLY: no escribe nada.

\set QUIET on
\set VERBOSITY terse
\pset tuples_only on
\pset format unaligned
begin transaction read only;
\o /dev/null
\if :{?expected}
select set_config('verify.expected', :'expected', true);
\else
select set_config('verify.expected', '', true);
\endif
\o

do $verify$
declare
  tgg constant uuid := '00000000-0000-4000-8000-000000000001';
  -- tablas de plataforma (igual que PLATFORM_TABLES en supabase/tests/isolation/guard.ts); platform_admins,
  -- password_resets y login_throttle son de 0035; tenant_slug_redirects, de 0038;
  -- tenant_integrations, de 0046; tenant_usage_daily y tenant_limits, de 0047;
  -- plans, platform_audit_log, platform_alerts, support_access_settings y support_access_grants, de 0048;
  -- access_portal_config y access_entries, de 0057 (portal de ingreso: solo service_role)
  platform constant text[] := array['tenants', 'tenant_domains', 'tenant_counters', 'platform_admins', 'password_resets', 'login_throttle',
                                    'tenant_slug_redirects', 'tenant_integrations',
                                    'tenant_usage_daily', 'tenant_limits',
                                    'plans', 'platform_audit_log', 'platform_alerts', 'support_access_settings', 'support_access_grants',
                                    'access_portal_config', 'access_entries'];
  expected jsonb := nullif(current_setting('verify.expected', true), '')::jsonb;
  fails int := 0;
  n bigint;
  m bigint;
  t text;
  r record;
  bad text;
  total_fk int := 0;
begin
  -- ---------- 0. ONG base ----------
  select count(*) into n from public.tenants where id = tgg and status = 'active';
  if n = 1 then raise notice 'PASS  ONG The Green God existe y está activa';
  else raise notice 'FAIL  ONG The Green God no existe o no está activa'; fails := fails + 1; end if;

  -- ---------- 1. tenant_id en cada tabla de negocio ----------
  select string_agg(p.tablename, ', ' order by p.tablename) into bad
  from pg_tables p
  where p.schemaname = 'public' and p.tablename <> all (platform)
    and not exists (
      select 1 from information_schema.columns c
      where c.table_schema = 'public' and c.table_name = p.tablename and c.column_name = 'tenant_id' and c.is_nullable = 'NO'
    );
  select count(*) into n from pg_tables where schemaname = 'public' and tablename <> all (platform);
  if bad is null then raise notice 'PASS  tenant_id NOT NULL en las % tablas de negocio', n;
  else raise notice 'FAIL  tablas sin tenant_id NOT NULL: %', bad; fails := fails + 1; end if;

  -- ---------- 2. conteos por tabla y filas sin ONG válida ----------
  for t in select tablename from pg_tables where schemaname = 'public' and tablename <> all (platform) order by 1 loop
    execute format('select count(*) from public.%I', t) into n;
    if expected is not null and expected ? t then
      if n = (expected ->> t)::bigint then raise notice 'PASS  conteo %: % (esperado %)', t, n, expected ->> t;
      else raise notice 'FAIL  conteo %: % (esperado %)', t, n, expected ->> t; fails := fails + 1; end if;
    else
      raise notice 'INFO  conteo %: %', t, n;
    end if;
  end loop;
  if expected is not null then
    for t in select k from jsonb_object_keys(expected) k
             where k not in (select tablename from pg_tables where schemaname = 'public') loop
      raise notice 'FAIL  conteo esperado para una tabla que no existe: %', t; fails := fails + 1;
    end loop;
  end if;

  bad := null;
  for t in
    select p.tablename from pg_tables p
    join information_schema.columns c on c.table_schema = 'public' and c.table_name = p.tablename and c.column_name = 'tenant_id'
    where p.schemaname = 'public' and p.tablename <> all (platform) order by 1
  loop
    execute format(
      'select count(*) from public.%I x where x.tenant_id is null or not exists (select 1 from public.tenants tn where tn.id = x.tenant_id)', t
    ) into n;
    if n > 0 then bad := coalesce(bad || ', ', '') || t || '=' || n; end if;
  end loop;
  if bad is null then raise notice 'PASS  ninguna fila con tenant_id nulo o de una ONG inexistente';
  else raise notice 'FAIL  filas con tenant_id nulo o inexistente: %', bad; fails := fails + 1; end if;

  -- ---------- 3. claves foráneas ----------
  select count(*) into n from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace and not convalidated;
  if n = 0 then raise notice 'PASS  todas las FK de public están validadas';
  else raise notice 'FAIL  % FK de public sin validar (NOT VALID)', n; fails := fails + 1; end if;

  -- FK simples entre dos tablas de negocio (deberían ser compuestas)
  select string_agg(k.conname, ', ') into bad
  from pg_constraint k
  where k.contype = 'f' and k.connamespace = 'public'::regnamespace and array_length(k.conkey, 1) = 1
    and exists (select 1 from pg_attribute a where a.attrelid = k.conrelid and a.attname = 'tenant_id' and not a.attisdropped)
    and exists (select 1 from pg_attribute a where a.attrelid = k.confrelid and a.attname = 'tenant_id' and not a.attisdropped)
    and k.confrelid::regclass::text <> 'tenants';
  if bad is null then raise notice 'PASS  ninguna FK simple entre tablas de negocio';
  else raise notice 'FAIL  FK simples entre tablas de negocio: %', bad; fails := fails + 1; end if;

  -- FK compuestas (tenant_id, col) -> (tenant_id, id): huérfanas y cruzadas buscando el padre SOLO por id
  bad := null;
  for r in
    select k.conname, k.conrelid::regclass as child, k.confrelid::regclass as parent, ca.attname as col
    from pg_constraint k
    join pg_attribute ta on ta.attrelid = k.conrelid and ta.attnum = k.conkey[1]
    join pg_attribute ca on ca.attrelid = k.conrelid and ca.attnum = k.conkey[2]
    where k.contype = 'f' and k.connamespace = 'public'::regnamespace and array_length(k.conkey, 1) = 2
      and ta.attname = 'tenant_id' and k.conrelid::regclass::text <> all (platform)
    order by 1
  loop
    total_fk := total_fk + 1;
    execute format(
      'select count(*) filter (where p.id is null), count(*) filter (where p.id is not null and p.tenant_id <> c.tenant_id)
         from %s c left join %s p on p.id = c.%I where c.%I is not null',
      r.child, r.parent, r.col, r.col
    ) into n, m;
    if n + m > 0 then bad := coalesce(bad || ', ', '') || r.conname || ' huérfanas=' || n || ' cruzadas=' || m; end if;
  end loop;
  -- esperado, sacado del catálogo: toda FK entre dos tablas de negocio (las dos con tenant_id; no las que van a
  -- tenants). Tiene que ser compuesta. Hoy son 47.
  select count(*) into n
  from pg_constraint k
  where k.contype = 'f' and k.connamespace = 'public'::regnamespace
    and k.confrelid::regclass::text <> 'tenants' and k.conrelid::regclass::text <> all (platform)
    and exists (select 1 from pg_attribute a where a.attrelid = k.conrelid and a.attname = 'tenant_id' and not a.attisdropped)
    and exists (select 1 from pg_attribute a where a.attrelid = k.confrelid and a.attname = 'tenant_id' and not a.attisdropped);
  if total_fk = n and n > 0 then raise notice 'PASS  % de % FK entre tablas de negocio son compuestas (tenant_id, col)', total_fk, n;
  else raise notice 'FAIL  % de % FK entre tablas de negocio son compuestas (tenant_id, col)', total_fk, n; fails := fails + 1; end if;
  if bad is null then raise notice 'PASS  0 filas huérfanas y 0 referencias a otra ONG en las % FK compuestas', total_fk;
  else raise notice 'FAIL  %', bad; fails := fails + 1; end if;

  -- ---------- 4. unicidades por ONG ----------
  -- toda restricción/índice único de una tabla de negocio debe empezar por tenant_id, salvo la PK por id
  -- (uuid, global por construcción), profiles.id (= auth.users.id) y tenant_users.alias_email (0035: el alias es
  -- único en toda la base porque es el email de Auth)
  select string_agg(i.indexrelid::regclass::text, ', ') into bad
  from pg_index i
  join pg_class c on c.oid = i.indrelid
  join pg_namespace s on s.oid = c.relnamespace
  where s.nspname = 'public' and i.indisunique and c.relname <> all (platform)
    and not i.indisprimary
    and (select a.attname from pg_attribute a where a.attrelid = i.indrelid and a.attnum = i.indkey[0]) is distinct from 'tenant_id'
    and i.indexrelid::regclass::text not like '%\_tenant\_id\_id\_key'
    and i.indexrelid::regclass::text <> 'tenant_users_alias_email_key';
  if bad is null then raise notice 'PASS  todas las unicidades de negocio son por ONG (empiezan por tenant_id)';
  else raise notice 'FAIL  unicidades globales: %', bad; fails := fails + 1; end if;

  select count(*) into n from pg_index i join pg_class c on c.oid = i.indrelid
  where c.relnamespace = 'public'::regnamespace and c.relname = 'business_settings' and i.indisprimary
    and pg_get_indexdef(i.indexrelid) like '%(tenant_id, key)%';
  if n = 1 then raise notice 'PASS  business_settings: clave primaria (tenant_id, key)';
  else raise notice 'FAIL  business_settings sin PK (tenant_id, key)'; fails := fails + 1; end if;

  -- duplicados dentro de una misma ONG (no debería haber: las restricciones lo impiden; control de datos)
  bad := null;
  for r in
    select c.relname as tbl, i.indexrelid::regclass::text as idx,
           (select string_agg(quote_ident(a.attname), ', ' order by k.ord)
              from unnest(i.indkey) with ordinality k(attnum, ord)
              join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum) as cols,
           -- los NULL no chocan en un índice único (salvo NULLS NOT DISTINCT): se excluyen del conteo
           (select string_agg(quote_ident(a.attname) || ' is not null', ' and ')
              from unnest(i.indkey) k(attnum)
              join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
             where not i.indnullsnotdistinct) as notnull,
           pg_get_expr(i.indpred, i.indrelid) as pred
    from pg_index i join pg_class c on c.oid = i.indrelid
    where c.relnamespace = 'public'::regnamespace and i.indisunique and c.relname <> all (platform)
      and 0 <> all (i.indkey::int2[])
  loop
    execute format('select count(*) from (select 1 from public.%I where (%s) and %s group by %s having count(*) > 1) d',
      r.tbl, coalesce(r.pred, 'true'), coalesce(r.notnull, 'true'), r.cols) into n;
    if n > 0 then bad := coalesce(bad || ', ', '') || r.idx || '=' || n; end if;
  end loop;
  if bad is null then raise notice 'PASS  0 duplicados por ONG en las unicidades';
  else raise notice 'FAIL  duplicados: %', bad; fails := fails + 1; end if;

  -- ---------- 5. usuarios ----------
  select count(*) into n
  from public.profiles p join auth.users u on u.id = p.id
  where u.raw_app_meta_data ->> 'tenant_id' is distinct from p.tenant_id::text;
  if n = 0 then raise notice 'PASS  todo usuario con perfil tiene app_metadata.tenant_id = tenant del perfil';
  else raise notice 'FAIL  % usuario(s) con perfil sin app_metadata.tenant_id o con otro valor', n; fails := fails + 1; end if;

  select count(*) into n from auth.users u where not exists (select 1 from public.profiles p where p.id = u.id);
  raise notice 'INFO  usuarios sin perfil (no ven nada; revisar a mano): %', n;

  -- ---------- 6. RLS ----------
  select string_agg(c.relname, ', ' order by c.relname) into bad
  from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname <> all (platform)
    and not (c.relrowsecurity and c.relforcerowsecurity
             and exists (select 1 from pg_policy pol where pol.polrelid = c.oid and pol.polname = 'tenant_isolation' and not pol.polpermissive));
  if bad is null then raise notice 'PASS  RLS activada y forzada + política restrictiva tenant_isolation en todas las tablas de negocio';
  else raise notice 'FAIL  tablas sin RLS forzada o sin tenant_isolation: %', bad; fails := fails + 1; end if;

  select string_agg(c.relname, ', ' order by c.relname) into bad
  from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relname = any (platform)
    and not (c.relrowsecurity and c.relforcerowsecurity);
  if bad is null then raise notice 'PASS  tablas de plataforma con RLS forzada';
  else raise notice 'FAIL  tablas de plataforma sin RLS forzada: %', bad; fails := fails + 1; end if;

  select count(*) into n from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'S')
    and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('anon', c.oid, 'insert')
         or has_table_privilege('anon', c.oid, 'update') or has_table_privilege('anon', c.oid, 'delete'));
  if n = 0 then raise notice 'PASS  anon sin privilegios sobre tablas, vistas ni secuencias de public';
  else raise notice 'FAIL  anon tiene privilegios sobre % objeto(s) de public', n; fails := fails + 1; end if;

  -- ---------- 7. storage ----------
  select count(*) into n from storage.objects o
  where o.bucket_id in (select b.id from storage.buckets b)   -- todos los buckets, también los que se creen después
    and split_part(o.name, '/', 1) not in (select tn.id::text from public.tenants tn);
  if n = 0 then raise notice 'PASS  0 objetos de storage sin prefijo de ONG (todos los buckets)';
  else raise notice 'FAIL  % objeto(s) de storage sin prefijo de ONG', n; fails := fails + 1; end if;

  select count(*) into n from pg_policy where polrelid = 'storage.objects'::regclass and polname = 'storage_tenant_prefix' and not polpermissive;
  if n = 1 then raise notice 'PASS  política restrictiva storage_tenant_prefix en storage.objects';
  else raise notice 'FAIL  falta storage_tenant_prefix'; fails := fails + 1; end if;

  select count(*) into n from pg_constraint
  where conname in ('org_documents_path_tenant', 'purchases_receipt_path_tenant', 'doctors_avatar_url_tenant',
                    'strains_image_url_tenant', 'business_settings_landing_media_tenant')
    and convalidated;
  if n = 5 then raise notice 'PASS  5 CHECK de rutas guardadas en la carpeta de la ONG (validados)';
  else raise notice 'FAIL  CHECK de rutas validados: % de 5', n; fails := fails + 1; end if;

  -- ---------- 8. contadores de ticket ----------
  select string_agg(format('%s: contador=%s máx=%s', d.tenant_id, coalesce(tc.value::text, 'sin contador'), d.mx), '; ') into bad
  from (select tenant_id, max(ticket_number) mx from public.dispensations group by tenant_id) d
  left join public.tenant_counters tc on tc.tenant_id = d.tenant_id and tc.key = 'ticket'
  where tc.value is null or tc.value < d.mx;
  if bad is null then raise notice 'PASS  contador ''ticket'' de cada ONG >= su máximo ticket_number';
  else raise notice 'FAIL  contadores atrasados: %', bad; fails := fails + 1; end if;

  for r in
    select tc.tenant_id, tc.value, (select max(ticket_number) from public.dispensations d where d.tenant_id = tc.tenant_id) mx
    from public.tenant_counters tc where tc.key = 'ticket' order by 1
  loop
    raise notice 'INFO  ticket % contador=% máx=%', r.tenant_id, r.value, coalesce(r.mx::text, '-');
  end loop;

  -- ---------- 9. slugs y dominios (0038) ----------
  select string_agg(t.slug, ', ' order by t.slug) into bad
  from public.tenants t
  where t.id <> '00000000-0000-4000-8000-0000000000ff'
    and not (t.slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$' and t.slug not like '%--%' and not public.is_reserved_slug(t.slug));
  if bad is null then raise notice 'PASS  todos los slugs cumplen la regla (sin "--" y fuera de la lista reservada)';
  else raise notice 'FAIL  slugs inválidos: %', bad; fails := fails + 1; end if;

  select count(*) into n from pg_constraint where conrelid = 'public.tenants'::regclass and conname = 'tenants_slug_ck' and convalidated;
  if n = 1 then raise notice 'PASS  check tenants_slug_ck presente y validado';
  else raise notice 'FAIL  falta tenants_slug_ck'; fails := fails + 1; end if;

  select string_agg(sr.old_slug, ', ' order by sr.old_slug) into bad
  from public.tenant_slug_redirects sr join public.tenants t on t.slug = sr.old_slug;
  if bad is null then raise notice 'PASS  ninguna redirección de slug pisa un slug vivo';
  else raise notice 'FAIL  redirecciones que son el slug vivo de una ONG: %', bad; fails := fails + 1; end if;

  select string_agg(td.hostname, ', ' order by td.hostname) into bad
  from public.tenant_domains td where td.is_primary and td.verified_at is null;
  if bad is null then raise notice 'PASS  ningún dominio primario sin verificar';
  else raise notice 'FAIL  dominios primarios sin verificar: %', bad; fails := fails + 1; end if;

  select count(*) into n from pg_constraint
  where conrelid = 'public.tenant_domains'::regclass and convalidated
    and conname in ('tenant_domains_verified_status_ck', 'tenant_domains_primary_verified_ck', 'tenant_domains_hostname_ck');
  if n = 3 then raise notice 'PASS  3 checks de tenant_domains (estado, primario verificado, hostname) validados';
  else raise notice 'FAIL  checks de tenant_domains validados: % de 3', n; fails := fails + 1; end if;

  -- ---------- 10. tenant_service con permisos mínimos (0040) y sin fallback (0041) ----------
  select string_agg(tablename, ', ' order by tablename) into bad
  from pg_policies where schemaname = 'public' and (policyname = 'tenant_service_all' or ('tenant_service' = any(roles) and cmd = 'ALL'));
  if bad is null then raise notice 'PASS  ninguna política FOR ALL para tenant_service (0040)';
  else raise notice 'FAIL  políticas FOR ALL de tenant_service en: %', bad; fails := fails + 1; end if;

  select string_agg(c.relname, ', ' order by c.relname) into bad
  from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
    and (c.relname = any (platform) or c.relname = 'tenant_users' or c.relkind <> 'r')
    and has_table_privilege('tenant_service', c.oid, 'select,insert,update,delete,truncate,references,trigger');
  if bad is null then raise notice 'PASS  tenant_service sin privilegios en tablas de plataforma, tenant_users ni vistas';
  else raise notice 'FAIL  tenant_service con privilegios en: %', bad; fails := fails + 1; end if;

  -- ---------- 10b. tenant_integrations (0046): existe, RLS forzada y solo service_role ----------
  if to_regclass('public.tenant_integrations') is null then
    raise notice 'FAIL  falta la tabla tenant_integrations (0046)'; fails := fails + 1;
  elsif exists (select 1 from pg_class c where c.oid = 'public.tenant_integrations'::regclass and not (c.relrowsecurity and c.relforcerowsecurity))
     or has_table_privilege('anon', 'public.tenant_integrations', 'select,insert,update,delete')
     or has_table_privilege('authenticated', 'public.tenant_integrations', 'select,insert,update,delete')
     or has_table_privilege('tenant_service', 'public.tenant_integrations', 'select,insert,update,delete')
     or not has_table_privilege('service_role', 'public.tenant_integrations', 'select,insert,update,delete') then
    raise notice 'FAIL  tenant_integrations: RLS no forzada o permisos distintos de solo service_role'; fails := fails + 1;
  else raise notice 'PASS  tenant_integrations con RLS forzada y acceso solo de service_role (0046)';
  end if;

  -- ---------- 10c. uso y límites (0047): tablas solo de service_role y usage_bump definer solo de service_role ----------
  if to_regclass('public.tenant_usage_daily') is null or to_regclass('public.tenant_limits') is null or to_regprocedure('public.usage_bump(uuid,text,bigint)') is null then
    raise notice 'FAIL  falta tenant_usage_daily, tenant_limits o usage_bump (0047)'; fails := fails + 1;
  elsif exists (select 1 from pg_class c where c.oid in ('public.tenant_usage_daily'::regclass, 'public.tenant_limits'::regclass) and not (c.relrowsecurity and c.relforcerowsecurity))
     or exists (select 1 from unnest(array['anon', 'authenticated', 'tenant_service']) as rl(rname)
                where has_table_privilege(rl.rname, 'public.tenant_usage_daily', 'select,insert,update,delete')
                   or has_table_privilege(rl.rname, 'public.tenant_limits', 'select,insert,update,delete')
                   or has_function_privilege(rl.rname, 'public.usage_bump(uuid,text,bigint)', 'execute'))
     or not has_function_privilege('service_role', 'public.usage_bump(uuid,text,bigint)', 'execute') then
    raise notice 'FAIL  uso y límites: RLS no forzada o permisos distintos de solo service_role'; fails := fails + 1;
  else raise notice 'PASS  tenant_usage_daily, tenant_limits y usage_bump solo de service_role (0047)';
  end if;

  -- ---------- 10d. núcleo de plataforma (0048): tablas solo de service_role, log de solo agregado, funciones definer, bucket privado ----------
  if to_regclass('public.plans') is null or to_regclass('public.platform_audit_log') is null or to_regclass('public.platform_alerts') is null
     or to_regclass('public.support_access_settings') is null or to_regclass('public.support_access_grants') is null
     or to_regprocedure('public.set_tenant_status(uuid,text,text,integer)') is null or to_regprocedure('public.purge_tenant_rows(uuid)') is null then
    raise notice 'FAIL  falta alguna tabla o función del núcleo de plataforma (0048)'; fails := fails + 1;
  elsif exists (select 1 from pg_class c where c.oid in ('public.plans'::regclass, 'public.platform_audit_log'::regclass, 'public.platform_alerts'::regclass,
                                                          'public.support_access_settings'::regclass, 'public.support_access_grants'::regclass)
                  and not (c.relrowsecurity and c.relforcerowsecurity))
     or exists (select 1 from unnest(array['anon', 'authenticated', 'tenant_service']) as rl(rname), unnest(array['plans', 'platform_audit_log', 'platform_alerts', 'support_access_settings', 'support_access_grants']) as tb(tname)
                where has_table_privilege(rl.rname, 'public.' || tb.tname, 'select,insert,update,delete'))
     or exists (select 1 from unnest(array['anon', 'authenticated', 'tenant_service']) as rl(rname)
                where has_function_privilege(rl.rname, 'public.set_tenant_status(uuid,text,text,integer)', 'execute')
                   or has_function_privilege(rl.rname, 'public.purge_tenant_rows(uuid)', 'execute'))
     or not has_function_privilege('service_role', 'public.set_tenant_status(uuid,text,text,integer)', 'execute')
     or not has_function_privilege('service_role', 'public.purge_tenant_rows(uuid)', 'execute') then
    raise notice 'FAIL  núcleo de plataforma: RLS no forzada o permisos distintos de solo service_role'; fails := fails + 1;
  elsif (select count(*) from pg_trigger where tgrelid = 'public.platform_audit_log'::regclass and not tgisinternal and tgname in ('platform_audit_log_no_change', 'platform_audit_log_no_truncate')) <> 2 then
    raise notice 'FAIL  platform_audit_log sin los triggers de solo agregado (0048)'; fails := fails + 1;
  elsif not exists (select 1 from storage.buckets where id = 'platform-exports' and not public) then
    raise notice 'FAIL  falta el bucket privado platform-exports (0048)'; fails := fails + 1;
  elsif not exists (select 1 from public.tenants where id = '00000000-0000-4000-8000-000000000001' and plan_id = (select id from public.plans where name = 'Piloto')) then
    raise notice 'FAIL  TGG no quedó con el plan Piloto (0048)'; fails := fails + 1;
  else raise notice 'PASS  núcleo de plataforma: tablas y funciones solo de service_role, log de solo agregado, bucket privado y TGG en Piloto (0048)';
  end if;

  -- ---------- 10e. cupos, alerta atómica y saldos (0049, 0050): topes en plans y tenant_limits, funciones solo de service_role, saldos invoker ----------
  if to_regprocedure('public.quota_usage(uuid)') is null or to_regprocedure('public.raise_platform_alert(text,text,uuid,text,jsonb)') is null
     or to_regprocedure('public.finance_account_balances()') is null
     or (select count(*) from information_schema.columns where table_schema = 'public' and table_name in ('plans', 'tenant_limits')
           and column_name in ('staff_max', 'members_max', 'storage_mb')) <> 6 then
    raise notice 'FAIL  falta alguna columna o función de cupos, alertas o saldos (0049, 0050)'; fails := fails + 1;
  elsif exists (select 1 from unnest(array['anon', 'authenticated', 'tenant_service']) as rl(rname)
                where has_function_privilege(rl.rname, 'public.quota_usage(uuid)', 'execute')
                   or has_function_privilege(rl.rname, 'public.raise_platform_alert(text,text,uuid,text,jsonb)', 'execute'))
     or not has_function_privilege('service_role', 'public.quota_usage(uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.raise_platform_alert(text,text,uuid,text,jsonb)', 'execute')
     or (select count(*) from pg_proc where oid in ('public.quota_usage(uuid)'::regprocedure, 'public.raise_platform_alert(text,text,uuid,text,jsonb)'::regprocedure)
           and prosecdef and array_to_string(proconfig, ',') like '%search_path=%') <> 2 then
    raise notice 'FAIL  quota_usage y raise_platform_alert: permisos distintos de solo service_role o sin security definer con search_path fijo (0049)'; fails := fails + 1;
  elsif (select prosecdef from pg_proc where oid = 'public.finance_account_balances()'::regprocedure)
     or has_function_privilege('anon', 'public.finance_account_balances()', 'execute')
     or not has_function_privilege('authenticated', 'public.finance_account_balances()', 'execute')
     or not has_function_privilege('tenant_service', 'public.finance_account_balances()', 'execute') then
    raise notice 'FAIL  finance_account_balances debe ser security invoker, sin anon y con authenticated y tenant_service (0050)'; fails := fails + 1;
  else raise notice 'PASS  cupos, alerta atómica y saldos de finanzas (0049, 0050)';
  end if;

  select count(*) into n from pg_proc
  where pronamespace = 'public'::regnamespace and proname in ('sole_active_tenant', 'tenant_default_fallback');
  select count(*) into m from pg_trigger where not tgisinternal and tgname like '%\_tenant\_default';
  if n = 0 and m = 0 then raise notice 'PASS  sin fallback de ONG única (funciones y triggers *_tenant_default borrados, 0041)';
  else raise notice 'FAIL  quedan % funciones y % triggers del fallback', n, m; fails := fails + 1; end if;

  -- ---------- 11. límite de intentos del TOTP (0042): solo service_role ejecuta las funciones ----------
  select count(*) into n from pg_proc
  where pronamespace = 'public'::regnamespace and proname in ('mfa_throttle_hit', 'mfa_throttle_locked_until')
    and has_function_privilege('service_role', oid, 'execute')
    and not has_function_privilege('anon', oid, 'execute')
    and not has_function_privilege('authenticated', oid, 'execute')
    and not has_function_privilege('tenant_service', oid, 'execute');
  if n = 2 then raise notice 'PASS  mfa_throttle_hit y mfa_throttle_locked_until solo para service_role (0042)';
  else raise notice 'FAIL  funciones de límite MFA con permisos correctos: % de 2', n; fails := fails + 1; end if;

  -- ---------- resultado ----------
  if fails = 0 then
    raise notice 'RESULTADO: PASS (0 FAIL)';
  else
    raise exception 'RESULTADO: FAIL (% control(es) fallaron)', fails;
  end if;
end
$verify$;

rollback;
