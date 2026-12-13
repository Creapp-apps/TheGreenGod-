-- 0084: conexión MCP (spec docs/superpowers/specs/2026-12-13-mcp-conexion-design.md, fase 1).
--
-- Cuatro tablas por ONG:
--   - mcp_settings: interruptor (viene apagado), aviso de organización aceptado y límites de inactividad.
--   - mcp_connections: una fila por conexión (pendiente → activa → revocada/vencida). Solo se guarda el hash de la credencial.
--   - mcp_audit: un registro por pedido del asistente. Solo se agrega: tenant_service no recibe update ni delete (ver 0085).
--   - panel_activity: último uso real del panel por sesión web; de ahí salen la inactividad de la sesión y la vigencia de las conexiones.
--
-- RLS habilitada y forzada; tenant_isolation restrictiva (como 0058); tenant_id inmutable.
-- Los permisos de tenant_service los genera 0085 (scripts/gen-tenant-service-trim.ts).
-- Solo suma. Reversa: drop de las cuatro tablas.

begin;

create table public.mcp_settings (
  tenant_id uuid primary key default public.current_tenant_id() references public.tenants (id) on delete cascade,
  enabled boolean not null default false,
  enabled_by uuid,
  enabled_at timestamptz,
  org_notice_version text,
  session_idle_min integer not null default 30 check (session_idle_min between 10 and 60),
  connection_idle_min integer not null default 15 check (connection_idle_min between 5 and 30),
  updated_at timestamptz not null default now()
);

create table public.mcp_connections (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  user_id uuid not null,
  label text not null check (char_length(label) between 1 and 60),
  status text not null default 'pendiente' check (status in ('pendiente', 'activa', 'revocada', 'vencida')),
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  pending_expires_at timestamptz not null,
  authorized_at timestamptz,
  consent_version text,
  auth_ip text,
  auth_user_agent text,
  web_session_id text,
  last_used_at timestamptz,
  last_used_ip text,
  last_client text,
  request_count integer not null default 0,
  ended_at timestamptz,
  end_reason text check (end_reason is null or end_reason in ('cierre_sesion', 'inactividad_web', 'inactividad_mcp', 'manual', 'presidencia', 'vida_maxima', 'desactivado')),
  ended_by uuid
);
create index mcp_connections_user_idx on public.mcp_connections (tenant_id, user_id, status);
create index mcp_connections_status_idx on public.mcp_connections (tenant_id, status, created_at desc);

create table public.mcp_audit (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  connection_id uuid not null,
  user_id uuid not null,
  tool text not null,
  args_summary jsonb not null default '{}'::jsonb,
  result text not null check (result in ('ok', 'denegado', 'error')),
  row_count integer not null default 0,
  duration_ms integer not null default 0,
  ip text,
  proposal_id uuid,
  at timestamptz not null default now()
);
create index mcp_audit_at_idx on public.mcp_audit (tenant_id, at desc);
create index mcp_audit_connection_idx on public.mcp_audit (tenant_id, connection_id, at desc);

create table public.panel_activity (
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  user_id uuid not null,
  session_id text not null,
  last_seen_at timestamptz not null default now(),
  primary key (tenant_id, user_id, session_id)
);

do $$
declare
  t text;
begin
  foreach t in array array['mcp_settings', 'mcp_connections', 'mcp_audit', 'panel_activity'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format(
      'create policy tenant_isolation on public.%I as restrictive for all to public using (tenant_id = (select public.current_tenant_id())) with check (tenant_id = (select public.current_tenant_id()))', t);
    execute format('create trigger %I before update of tenant_id on public.%I for each row execute function public.forbid_tenant_change()', t || '_tenant_immutable', t);
    execute format('revoke all on public.%I from anon, authenticated, tenant_service, public', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end
$$;

create trigger mcp_settings_touch_updated_at before update on public.mcp_settings
  for each row execute function public.touch_updated_at();

commit;
