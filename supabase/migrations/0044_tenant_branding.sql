-- MiONG Fase 4, Task 3: marca por ONG (spec §5.1, §9).
--
-- tenant_branding: una fila por ONG (1:1 con tenants). Nombre visible, frase, rutas de logos y paleta.
--   - Colores: null o hex de 6 dígitos en minúsculas (`#rrggbb`). Nada más entra: ni `red;}</style>` ni nombres CSS.
--     El contraste se controla en el servidor al guardar (fixPalette, Task 2/9): la base solo garantiza el formato.
--   - Rutas de logos: null o `<tenant_id>/brand/<archivo>` de la ONG de la fila (mismo criterio que 0031: la carpeta
--     es la ONG). El archivo no empieza con punto y solo usa [A-Za-z0-9._-]: sin `..`, barras ni otra ONG.
--   - RLS habilitada y forzada; tenant_isolation restrictiva (como 0029); tenant_id inmutable (forbid_tenant_change).
--   - authenticated: lee y escribe solo is_admin() (Presidente de su ONG). anon: nada. Sin DELETE para nadie de la ONG.
--   - tenant_service: sin privilegios acá. Los da 0045, generada desde tenant-service-grants.json.
-- Siembra la fila de TGG con la paleta actual de globals.css. Los logos de TGG se suben después desde Ajustes.
--
-- Reversa: bloque `rollback-0044` en docs/runbooks/tenancy-rollback.md.

begin;

create table public.tenant_branding (
  tenant_id uuid primary key default public.current_tenant_id() references public.tenants (id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) between 1 and 80),
  tagline text check (tagline is null or char_length(tagline) <= 160),
  logo_mark_path text,
  logo_wordmark_path text,
  favicon_path text,
  og_image_path text,
  color_primary text check (color_primary is null or color_primary ~ '^#[0-9a-f]{6}$'),
  color_primary_dark text check (color_primary_dark is null or color_primary_dark ~ '^#[0-9a-f]{6}$'),
  color_tint text check (color_tint is null or color_tint ~ '^#[0-9a-f]{6}$'),
  color_accent text check (color_accent is null or color_accent ~ '^#[0-9a-f]{6}$'),
  color_night text check (color_night is null or color_night ~ '^#[0-9a-f]{6}$'),
  color_on_night text check (color_on_night is null or color_on_night ~ '^#[0-9a-f]{6}$'),
  color_on_night_dim text check (color_on_night_dim is null or color_on_night_dim ~ '^#[0-9a-f]{6}$'),
  color_line text check (color_line is null or color_line ~ '^#[0-9a-f]{6}$'),
  color_mist text check (color_mist is null or color_mist ~ '^#[0-9a-f]{6}$'),
  color_ink text check (color_ink is null or color_ink ~ '^#[0-9a-f]{6}$'),
  color_muted text check (color_muted is null or color_muted ~ '^#[0-9a-f]{6}$'),
  updated_at timestamptz not null default now(),
  -- el uuid solo tiene [0-9a-f-]: concatenarlo en la expresión regular es seguro
  constraint tenant_branding_logo_mark_path_tenant
    check (logo_mark_path is null or logo_mark_path ~ ('^' || tenant_id::text || '/brand/[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$')),
  constraint tenant_branding_logo_wordmark_path_tenant
    check (logo_wordmark_path is null or logo_wordmark_path ~ ('^' || tenant_id::text || '/brand/[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$')),
  constraint tenant_branding_favicon_path_tenant
    check (favicon_path is null or favicon_path ~ ('^' || tenant_id::text || '/brand/[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$')),
  constraint tenant_branding_og_image_path_tenant
    check (og_image_path is null or og_image_path ~ ('^' || tenant_id::text || '/brand/[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$'))
);

create trigger tenant_branding_tenant_immutable before update of tenant_id on public.tenant_branding
  for each row execute function public.forbid_tenant_change();
create trigger tenant_branding_touch_updated_at before update on public.tenant_branding
  for each row execute function public.touch_updated_at();

alter table public.tenant_branding enable row level security;
alter table public.tenant_branding force row level security;

create policy tenant_isolation on public.tenant_branding as restrictive for all to public
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

create policy admin_select_tenant_branding on public.tenant_branding as permissive for select to authenticated
  using ((select public.is_admin()));
create policy admin_insert_tenant_branding on public.tenant_branding as permissive for insert to authenticated
  with check ((select public.is_admin()));
create policy admin_update_tenant_branding on public.tenant_branding as permissive for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

revoke all on public.tenant_branding from anon, authenticated, tenant_service, public;
grant select, insert, update on public.tenant_branding to authenticated;
grant all on public.tenant_branding to service_role;

-- TGG: nombre y paleta actual de src/app/globals.css (--color-pub-*). Sin logos: se suben desde Ajustes → Marca.
insert into public.tenant_branding (
  tenant_id, display_name,
  color_primary, color_primary_dark, color_tint, color_accent,
  color_night, color_on_night, color_on_night_dim, color_line,
  color_mist, color_ink, color_muted
)
select '00000000-0000-4000-8000-000000000001', 'The Green God',
  '#2c7554', '#174432', '#dcebe2', '#b8f24a',
  '#0f2a1e', '#eaf4ec', '#9fc0ab', '#d3e1d8',
  '#f1f6f3', '#14261e', '#46594f'
where exists (select 1 from public.tenants where id = '00000000-0000-4000-8000-000000000001');

commit;
