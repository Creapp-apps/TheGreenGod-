-- 0098: membresía elegida por el socio al entrar por primera vez a su portal. Guarda el `slug` del plan (Ajustes → Planes);
-- null = todavía no eligió. Si la ONG borra ese plan, el socio vuelve a elegir.
alter table public.members
  add column if not exists membership_plan_slug text;
