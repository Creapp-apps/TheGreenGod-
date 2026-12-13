-- Consentimiento informado (PDF/foto) que sube la persona en el formulario de asociación («Sí, ya lo tengo»).
-- jsonb { file, name } del archivo en el bucket privado org-documents (<tenant>/consentimientos/<file>).
alter table public.leads add column if not exists consentimiento_doc jsonb;
