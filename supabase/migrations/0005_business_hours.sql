-- Horario de atención + directorio de staff para asignación.

create table public.business_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.business_settings enable row level security;

-- Staff lee; escribe solo service_role (sin policies de escritura).
create policy "staff_read_business_settings"
  on public.business_settings for select to authenticated using (true);

-- Sin fila 'business_hours' => el bot asume siempre abierto.
-- Forma: { "tz": "America/Argentina/Buenos_Aires",
--          "days": { "0": null, "1": {"open":"09:00","close":"18:00"}, ... } }
-- Ejemplo (ejecutar a mano):
--   insert into public.business_settings (key, value) values ('business_hours',
--     '{"tz":"America/Argentina/Buenos_Aires","days":{"0":null,"1":{"open":"09:00","close":"18:00"},"2":{"open":"09:00","close":"18:00"},"3":{"open":"09:00","close":"18:00"},"4":{"open":"09:00","close":"18:00"},"5":{"open":"09:00","close":"18:00"},"6":null}}');

-- Directorio de staff: cualquier usuario autenticado lee perfiles (id, full_name, role)
-- para poder elegir a quién asignar una conversación. Aceptable en Fase 1.
create policy "profiles: staff lee directorio" on public.profiles
  for select to authenticated using (true);
