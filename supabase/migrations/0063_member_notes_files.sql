-- 0063: notas y archivos adjuntos en la ficha de cada socio/paciente.
--
--   - members.notes_log: lista de notas (id, text, by, by_name, at). Se suman desde la pestaña «Notas» de la ficha;
--     la columna `notes` de siempre (texto único del formulario) queda como está.
--   - members.files: archivos adjuntos (id, name, path, mime, size, by, at). Los archivos van al bucket privado
--     org-documents, bajo `<tenant>/members/<socio>/…`, y se abren con URL firmada de corta duración.
--
-- Son columnas de `members` y no tablas nuevas: heredan RLS forzada, aislamiento por ONG y los permisos de
-- tenant_service que ya tiene la tabla. Solo suma; no toca datos. Reversa: drop de las dos columnas.

begin;

alter table public.members
  add column notes_log jsonb not null default '[]'::jsonb,
  add column files jsonb not null default '[]'::jsonb;

alter table public.members
  add constraint members_notes_log_array check (jsonb_typeof(notes_log) = 'array' and jsonb_array_length(notes_log) <= 200),
  add constraint members_files_array check (jsonb_typeof(files) = 'array' and jsonb_array_length(files) <= 50);

commit;
