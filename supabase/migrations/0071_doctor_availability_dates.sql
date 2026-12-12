-- Agenda del médico en dos modos EXCLUYENTES: 'semanal' (horario fijo por día de la semana, como hasta ahora) o
-- 'mensual' (rangos por fecha puntual, fila con `date`). Solo rige el modo activo; los datos del otro se conservan.
-- Aditiva: las filas existentes quedan con date null y todos los médicos con modo 'semanal': nada cambia.
alter table public.doctor_availability add column if not exists date date;
create index if not exists doctor_availability_doctor_date_idx on public.doctor_availability (doctor_id, date) where date is not null;
alter table public.doctors add column if not exists schedule_mode text not null default 'semanal' check (schedule_mode in ('semanal', 'mensual'));
