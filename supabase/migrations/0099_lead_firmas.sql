-- 0099: firmas online de documentos del trámite de asociación (spec docs/superpowers/specs/2026-12-18-solicitud-alta-firma-design.md).
--
-- Una fila por documento firmado a mano en pantalla por la persona (hoy: la «Nota de solicitud de membresía»; la declaración
-- jurada sigue en las columnas dj_* de leads). Se guarda lo firmado como evidencia: el texto exacto que vio, la firma
-- (PNG data URL), la versión del texto, la fecha y un hash SHA-256 de texto + firma. Son datos sensibles: solo se leen en el
-- detalle del lead. Un tipo de documento nuevo se suma ampliando el check de `kind`, sin tablas nuevas.
-- RLS forzada; tenant_isolation restrictiva (como 0086); tenant_id inmutable. Los permisos de tenant_service los genera 0100.
-- Solo suma. Reversa: drop de la tabla.

begin;

create table public.lead_firmas (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  lead_id uuid not null,
  kind text not null check (kind in ('solicitud_alta')),
  texto text not null,
  firma text not null,
  version text not null,
  hash text not null,
  firmada_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (lead_id, kind),
  -- FK compuesta por ONG (regla de 0028): una firma no puede apuntar a un lead de otra ONG.
  foreign key (tenant_id, lead_id) references public.leads (tenant_id, id) on delete cascade
);
create index lead_firmas_tenant_lead_idx on public.lead_firmas (tenant_id, lead_id);

alter table public.lead_firmas enable row level security;
alter table public.lead_firmas force row level security;
create policy tenant_isolation on public.lead_firmas as restrictive for all to public
  using (tenant_id = (select public.current_tenant_id())) with check (tenant_id = (select public.current_tenant_id()));
create trigger lead_firmas_tenant_immutable before update of tenant_id on public.lead_firmas
  for each row execute function public.forbid_tenant_change();
revoke all on public.lead_firmas from anon, authenticated, tenant_service, public;
grant all on public.lead_firmas to service_role;

commit;
