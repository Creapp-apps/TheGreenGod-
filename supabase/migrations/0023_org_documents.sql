-- Documentos de la ONG (Ajustes → Documentos). SOLO admin.
-- La lista de documentos requeridos vive en el código (src/lib/org/documents.ts) para poder
-- ajustarla sin migraciones: acá solo se guardan los archivos cargados, por clave de documento.
-- Los archivos van al bucket PRIVADO org-documents (sin policies: solo service_role, tras validar
-- el rol en el servidor, y se abren con URL firmada de corta duración).

create table public.org_documents (
  id          uuid primary key default gen_random_uuid(),
  doc_key     text not null,
  file_path   text not null unique,
  file_name   text not null,
  mime        text not null,
  size_bytes  integer not null check (size_bytes > 0),
  uploaded_by uuid references public.profiles(id) on delete set null,
  uploaded_at timestamptz not null default now()
);

create index org_documents_key_idx on public.org_documents(doc_key, uploaded_at desc);

alter table public.org_documents enable row level security;

create policy "admin_read_org_documents"   on public.org_documents for select to authenticated using (public.is_admin());
create policy "admin_insert_org_documents" on public.org_documents for insert to authenticated with check (public.is_admin() and uploaded_by = auth.uid());
create policy "admin_delete_org_documents" on public.org_documents for delete to authenticated using (public.is_admin());

revoke all on public.org_documents from anon;
revoke update on public.org_documents from authenticated;

insert into storage.buckets (id, name, public)
values ('org-documents', 'org-documents', false)
on conflict (id) do nothing;
