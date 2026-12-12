-- Médico tratante del socio: por defecto el que lo atendió en la consulta; se puede cambiar (el médico deja la ONG, etc.).
-- Aditiva y segura: columna nueva nullable. Rellena a los socios existentes con el médico de su último turno atendido.
alter table public.members add column if not exists treating_doctor_id uuid references public.doctors (id) on delete set null;

update public.members m
set treating_doctor_id = (
  select a.doctor_id
  from public.appointments a
  where a.contact_id = m.contact_id and a.status in ('atendido', 'confirmado')
  order by (a.status = 'atendido') desc, a.starts_at desc
  limit 1
)
where m.treating_doctor_id is null;
