-- 0064: rangos de THC y CBD en el catálogo («18%–25%»).
--
-- thc_pct / cbd_pct pasan a ser el mínimo (o el valor exacto) y las columnas nuevas *_max el tope del rango.
-- *_max nulo = valor exacto, como hasta ahora: los datos existentes no cambian. Un máximo exige mínimo y no puede
-- ser menor que él. Solo suma columnas; heredan RLS y permisos de `strains`. Reversa: drop de las dos columnas.

begin;

alter table public.strains
  add column thc_pct_max numeric(4, 1) check (thc_pct_max between 0 and 100),
  add column cbd_pct_max numeric(4, 1) check (cbd_pct_max between 0 and 100);

alter table public.strains
  add constraint strains_thc_range check (thc_pct_max is null or (thc_pct is not null and thc_pct_max >= thc_pct)),
  add constraint strains_cbd_range check (cbd_pct_max is null or (cbd_pct is not null and cbd_pct_max >= cbd_pct));

commit;
