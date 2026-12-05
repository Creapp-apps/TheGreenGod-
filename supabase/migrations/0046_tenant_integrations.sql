-- MiONG Fase 5, Task 2: integraciones por ONG (Meta, Mercado Pago, WhatsApp, Instagram).
--
-- tenant_integrations: tabla de PLATAFORMA (como tenant_domains/tenant_slug_redirects, 0038). La usa solo el servidor con
-- service_role: ni authenticated, ni anon, ni tenant_service tienen acceso (las credenciales cifradas nunca llegan a la ONG
-- por la API). RLS habilitada y forzada, sin políticas.
--   - secrets_encrypted: iv(12)|tag(16)|ciphertext (AES-256-GCM, src/lib/crypto/integration-secrets.ts); key_version la KEK.
--   - public_identifiers: ids públicos de Meta. Un mismo phone_number_id, page_id o ig_user_id no puede estar en dos ONG
--     (índices únicos parciales por proveedor): el webhook entrante resuelve la ONG por ese id.
--   - webhook_key: clave aleatoria de 48 hex para la URL del webhook de cada ONG.
--
-- Reversa: bloque `rollback-0046` en docs/runbooks/tenancy-rollback.md.

begin;

create table public.tenant_integrations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id),
  provider text not null check (provider in ('meta', 'mercadopago', 'whatsapp', 'instagram')),
  webhook_key text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  public_identifiers jsonb not null default '{}',
  secrets_encrypted bytea,
  key_version int,
  status text not null default 'disconnected' check (status in ('connected', 'disconnected', 'error')),
  last_ok_at timestamptz,
  last_error_at timestamptz,
  last_polled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tenant_integrations_tenant_provider_key unique (tenant_id, provider)
);

create unique index tenant_integrations_phone_number_id_key
  on public.tenant_integrations (provider, (public_identifiers ->> 'phone_number_id'))
  where public_identifiers ->> 'phone_number_id' is not null;
create unique index tenant_integrations_page_id_key
  on public.tenant_integrations (provider, (public_identifiers ->> 'page_id'))
  where public_identifiers ->> 'page_id' is not null;
create unique index tenant_integrations_ig_user_id_key
  on public.tenant_integrations (provider, (public_identifiers ->> 'ig_user_id'))
  where public_identifiers ->> 'ig_user_id' is not null;

create trigger tenant_integrations_tenant_immutable before update of tenant_id on public.tenant_integrations
  for each row execute function public.forbid_tenant_change();
create trigger tenant_integrations_touch_updated_at before update on public.tenant_integrations
  for each row execute function public.touch_updated_at();

alter table public.tenant_integrations enable row level security;
alter table public.tenant_integrations force row level security;
revoke all on public.tenant_integrations from anon, authenticated, tenant_service, public;
grant all on public.tenant_integrations to service_role;

commit;
