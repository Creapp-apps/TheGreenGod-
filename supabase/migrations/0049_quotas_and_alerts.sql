-- MiONG Fase 7, Task 1 (parte 1): cupos de ONG y alerta atómica.
--
-- plans y tenant_limits suman tres topes: staff_max (usuarios de la ONG que no son pacientes), members_max (socios activos)
-- y storage_mb (megabytes en Storage). null = sin tope; check >= 0. Un único hard_block por ONG (el de tenant_limits)
-- gobierna todos los cupos.
--
-- quota_usage(p_tenant): lo que la ONG usa hoy. staff = profiles activos con role <> 'paciente'; members = members con
-- status = 'activo'; storage_bytes = suma del tamaño de storage.objects bajo el prefijo '<p_tenant>/', sin el bucket de plataforma platform-exports (las exportaciones no cuentan para el cupo). Security definer,
-- search_path fijo, solo service_role: el servidor le pasa la ONG que resolvió del pedido.
--
-- raise_platform_alert(...): abre una alerta de plataforma o, si ya hay una abierta con el mismo dedupe_key, suma 1 a count.
-- Una sola sentencia (insert … on conflict do update) para que 20 llamadas simultáneas dejen una fila con count 20.
-- Con dedupe_key null nunca hay conflicto: cada llamada abre una fila. La severidad solo sube a 'critical'. p_meta no debe llevar PII
-- ni secretos (solo conteos). Security definer, solo service_role.
--
-- Solo suma: el código viejo sigue andando con esta migración aplicada. Reversa: bloque `rollback-0049`.

begin;

alter table public.plans
  add column staff_max int check (staff_max is null or staff_max >= 0),
  add column members_max int check (members_max is null or members_max >= 0),
  add column storage_mb int check (storage_mb is null or storage_mb >= 0);

alter table public.tenant_limits
  add column staff_max int check (staff_max is null or staff_max >= 0),
  add column members_max int check (members_max is null or members_max >= 0),
  add column storage_mb int check (storage_mb is null or storage_mb >= 0);

create or replace function public.quota_usage(p_tenant uuid)
returns table (staff bigint, members bigint, storage_bytes bigint)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    (select count(*) from public.profiles p where p.tenant_id = p_tenant and p.active and p.role <> 'paciente'),
    (select count(*) from public.members m where m.tenant_id = p_tenant and m.status = 'activo'),
    (select coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint
       from storage.objects o where o.bucket_id <> 'platform-exports' and starts_with(o.name, p_tenant::text || '/'));
$$;

create or replace function public.raise_platform_alert(p_kind text, p_severity text, p_tenant uuid, p_dedupe text, p_meta jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.platform_alerts as a (kind, severity, tenant_id, dedupe_key, meta)
  values (p_kind, p_severity, p_tenant, p_dedupe, coalesce(p_meta, '{}'::jsonb))
  on conflict (dedupe_key) where resolved_at is null
  do update set count = a.count + 1, last_at = now(),
    severity = case when excluded.severity = 'critical' then 'critical' else a.severity end;
end;
$$;

revoke execute on function public.quota_usage(uuid) from public, anon, authenticated, tenant_service;
grant execute on function public.quota_usage(uuid) to service_role;
revoke execute on function public.raise_platform_alert(text, text, uuid, text, jsonb) from public, anon, authenticated, tenant_service;
grant execute on function public.raise_platform_alert(text, text, uuid, text, jsonb) to service_role;

commit;
