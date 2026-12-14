-- Documentos que la persona sube en el enlace de firma (DNI frente/dorso, credencial REPROCANN frente/dorso).
-- Forma: { "dni_frente": { "file": "<uuid>.jpg", "name": "dni.jpg" }, ... }. El consentimiento informado sigue en consentimiento_doc.
-- Opcional: las solicitudes anteriores no lo tienen.
alter table public.leads add column if not exists documentos jsonb;
