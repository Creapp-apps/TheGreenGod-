-- Legajo del socio: datos de la ficha de alta (personales ampliados, domicilio desglosado, contacto de emergencia,
-- autorización REPROCANN e información clínica del consentimiento). jsonb aditivo en members: sin tabla nueva,
-- hereda el aislamiento por ONG y los permisos de la fila. Los archivos del legajo van en members.files (campo kind).
alter table public.members add column if not exists legajo jsonb not null default '{}'::jsonb;
