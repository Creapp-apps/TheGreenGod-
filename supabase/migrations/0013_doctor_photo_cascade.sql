-- Foto de perfil del médico + borrado en cascada de sus turnos.
alter table public.doctors add column if not exists avatar_url text;

-- Eliminar un médico elimina sus turnos (la UI lo advierte con confirmación explícita).
-- reprocann_cases.doctor_id ya es "on delete set null": los expedientes se conservan.
alter table public.appointments drop constraint if exists appointments_doctor_id_fkey;
alter table public.appointments
  add constraint appointments_doctor_id_fkey
  foreign key (doctor_id) references public.doctors(id) on delete cascade;

-- Bucket público para las fotos (se sirven en el sitio público). Escritura solo vía service_role.
insert into storage.buckets (id, name, public)
values ('doctor-photos', 'doctor-photos', true)
on conflict (id) do nothing;
