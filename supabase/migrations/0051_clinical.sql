-- 0051: módulo clínico del médico (historia clínica, evoluciones, plantillas y documentos).
--
-- Datos de salud: solo se accede por el servidor con el rol tenant_service (0052), nunca por authenticated ni anon.
-- Los permisos por rol (médico: solo sus pacientes; presidente: lectura) los valida la aplicación antes de leer o escribir.
--   - clinical_admissions: una admisión por socio (diagnóstico, medicación y línea base de dolor y calidad de vida).
--   - clinical_evolutions: línea de tiempo del socio. Cada edición guarda lo anterior en edit_history (auditoría).
--   - clinical_templates: formularios configurables (kind=evolucion: campos) y modelos de texto (kind=documento: cuerpo).
--   - clinical_documents: recetas, certificados e indicaciones emitidos. Inmutables: no se editan después de emitidos.
--   - doctors.signature_path: firma del profesional en el bucket privado org-documents (`<ONG>/signatures/...`).
--   RLS habilitada y forzada; tenant_isolation restrictiva (como 0029); tenant_id inmutable (forbid_tenant_change).
--
-- Solo suma. Reversa: bloque `rollback-0051` en docs/runbooks/tenancy-rollback.md.

begin;

create table public.clinical_admissions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  member_id uuid not null,
  diagnosis text check (diagnosis is null or char_length(diagnosis) <= 4000),
  medications text check (medications is null or char_length(medications) <= 4000),
  baseline_qol smallint check (baseline_qol is null or baseline_qol between 0 and 100),
  baseline_pain_avg numeric(3, 1) check (baseline_pain_avg is null or baseline_pain_avg between 0 and 10),
  baseline_pain_worst numeric(3, 1) check (baseline_pain_worst is null or baseline_pain_worst between 0 and 10),
  notes text check (notes is null or char_length(notes) <= 8000),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint clinical_admissions_member_fk foreign key (tenant_id, member_id) references public.members (tenant_id, id) on delete cascade,
  constraint clinical_admissions_one_per_member unique (tenant_id, member_id)
);

create table public.clinical_templates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  kind text not null check (kind in ('evolucion', 'documento')),
  name text not null check (char_length(name) between 1 and 120),
  description text check (description is null or char_length(description) <= 400),
  fields jsonb not null default '[]'::jsonb,
  body text check (body is null or char_length(body) <= 8000),
  active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint clinical_templates_id_tenant unique (tenant_id, id)
);

create table public.clinical_evolutions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  member_id uuid not null,
  doctor_id uuid,
  evolved_on date not null default current_date,
  title text not null check (char_length(title) between 1 and 160),
  eva_score smallint check (eva_score is null or eva_score between 0 and 10),
  improvement_percent numeric(5, 1),
  adverse_effects text check (adverse_effects is null or char_length(adverse_effects) <= 4000),
  notes text check (notes is null or char_length(notes) <= 8000),
  template_id uuid,
  template_data jsonb not null default '{}'::jsonb,
  next_follow_up_on date,
  attachments jsonb not null default '[]'::jsonb,
  ai_summary jsonb,
  edit_history jsonb not null default '[]'::jsonb,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint clinical_evolutions_member_fk foreign key (tenant_id, member_id) references public.members (tenant_id, id) on delete cascade,
  constraint clinical_evolutions_doctor_fk foreign key (tenant_id, doctor_id) references public.doctors (tenant_id, id) on delete set null (doctor_id),
  constraint clinical_evolutions_template_fk foreign key (tenant_id, template_id) references public.clinical_templates (tenant_id, id) on delete set null (template_id)
);
create index clinical_evolutions_member_idx on public.clinical_evolutions (tenant_id, member_id, evolved_on desc);
create index clinical_evolutions_followup_idx on public.clinical_evolutions (tenant_id, next_follow_up_on) where next_follow_up_on is not null;

create table public.clinical_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  member_id uuid not null,
  doctor_id uuid,
  kind text not null check (kind in ('receta', 'certificado', 'indicaciones')),
  title text not null check (char_length(title) between 1 and 160),
  body text not null check (char_length(body) between 1 and 8000),
  issued_on date not null default current_date,
  created_by uuid,
  created_at timestamptz not null default now(),
  constraint clinical_documents_member_fk foreign key (tenant_id, member_id) references public.members (tenant_id, id) on delete cascade,
  constraint clinical_documents_doctor_fk foreign key (tenant_id, doctor_id) references public.doctors (tenant_id, id) on delete set null (doctor_id)
);
create index clinical_documents_member_idx on public.clinical_documents (tenant_id, member_id, issued_on desc);

-- Firma del profesional: ruta `<ONG>/signatures/<archivo>` del bucket privado org-documents.
alter table public.doctors add column signature_path text;
alter table public.doctors add constraint doctors_signature_path_tenant
  check (signature_path is null or signature_path ~ ('^' || tenant_id::text || '/signatures/[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$'));

do $$
declare
  t text;
begin
  foreach t in array array['clinical_admissions', 'clinical_templates', 'clinical_evolutions', 'clinical_documents'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format(
      'create policy tenant_isolation on public.%I as restrictive for all to public using (tenant_id = (select public.current_tenant_id())) with check (tenant_id = (select public.current_tenant_id()))',
      t);
    execute format('create trigger %I before update of tenant_id on public.%I for each row execute function public.forbid_tenant_change()', t || '_tenant_immutable', t);
    execute format('revoke all on public.%I from anon, authenticated, tenant_service, public', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end
$$;

create trigger clinical_admissions_touch_updated_at before update on public.clinical_admissions
  for each row execute function public.touch_updated_at();
create trigger clinical_templates_touch_updated_at before update on public.clinical_templates
  for each row execute function public.touch_updated_at();
create trigger clinical_evolutions_touch_updated_at before update on public.clinical_evolutions
  for each row execute function public.touch_updated_at();

commit;
