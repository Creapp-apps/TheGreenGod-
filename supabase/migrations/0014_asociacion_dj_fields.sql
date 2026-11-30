-- Datos que necesita la Declaración Jurada del Paciente (Res. 1780/2025),
-- cargados por el paciente en el formulario de asociación.
-- Las policies RLS de leads y los grants de 0011 ya cubren columnas nuevas.
-- diagnostico es dato de salud sensible: solo se lee en el detalle del lead
-- (nunca en el listado ni en el inbox).

alter table public.leads
  add column if not exists domicilio          text,
  add column if not exists localidad          text,
  add column if not exists provincia          text,
  add column if not exists medico_tratante    text,
  add column if not exists medico_matricula   text,
  add column if not exists diagnostico        text;
