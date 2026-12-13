-- 0086: propuestas de escritura del asistente MCP (spec docs/superpowers/specs/2026-12-13-mcp-conexion-design.md, fase 2).
--
-- El asistente no escribe: crea una propuesta pendiente (qué cambia y sobre quién). La persona dueña de la conexión la
-- aprueba o la rechaza en el panel y recién ahí se ejecuta, con su identidad. Vence a los 10 minutos.
-- RLS forzada; tenant_isolation restrictiva (como 0084); tenant_id inmutable. Los permisos de tenant_service los genera 0087.
-- Solo suma. Reversa: drop de la tabla.

begin;

create table public.mcp_proposals (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  connection_id uuid not null,
  user_id uuid not null,
  action text not null check (action in ('incorporacion.mover', 'incorporacion.nota', 'turno.confirmar', 'turno.cancelar', 'socio.estado')),
  args jsonb not null default '{}'::jsonb,
  summary text not null check (char_length(summary) between 1 and 300),
  status text not null default 'pendiente' check (status in ('pendiente', 'aprobada', 'rechazada', 'vencida', 'fallida')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  decided_at timestamptz,
  decided_by uuid,
  result jsonb
);
create index mcp_proposals_user_idx on public.mcp_proposals (tenant_id, user_id, status, created_at desc);

alter table public.mcp_proposals enable row level security;
alter table public.mcp_proposals force row level security;
create policy tenant_isolation on public.mcp_proposals as restrictive for all to public
  using (tenant_id = (select public.current_tenant_id())) with check (tenant_id = (select public.current_tenant_id()));
create trigger mcp_proposals_tenant_immutable before update of tenant_id on public.mcp_proposals
  for each row execute function public.forbid_tenant_change();
revoke all on public.mcp_proposals from anon, authenticated, tenant_service, public;
grant all on public.mcp_proposals to service_role;

commit;
