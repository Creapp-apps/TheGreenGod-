-- 0055: perfil sensorial de la genética (gráfico radar). jsonb { citrico, dulce, terroso, potencia, relajante, energizante } con valores 0–10.
-- Nulo = sin calibrar (no se muestra el radar en el sitio). tenant_service ya tiene grants de tabla sobre strains (0043).
alter table public.strains
  add column profile jsonb check (profile is null or jsonb_typeof(profile) = 'object');
