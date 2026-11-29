-- Grants base para los roles de Supabase.
--
-- Las migraciones previas activaron RLS y crearon policies, pero nunca otorgaron
-- el privilegio de tabla (SELECT/INSERT/UPDATE/DELETE) a anon/authenticated. Sin
-- ese GRANT, PostgreSQL rechaza la query ANTES de evaluar RLS
-- ("42501 permission denied for table ..."), dejando la app inutilizable para
-- usuarios logueados. Este proyecto no trajo los default privileges estándar de
-- Supabase, así que los fijamos acá de forma explícita.
--
-- La seguridad real sigue estando en las policies RLS (ya activas en todas las
-- tablas de public): el GRANT solo habilita el acceso a la tabla; RLS decide qué
-- filas ve cada rol. En tablas sin policy para un rol, ese rol no ve nada.

-- Acceso al schema.
grant usage on schema public to anon, authenticated, service_role;

-- DML sobre las tablas existentes. RLS gatea las filas.
grant select, insert, update, delete on all tables in schema public to anon, authenticated;
grant all on all tables in schema public to service_role;

-- Secuencias (p.ej. columnas serial / identity).
grant usage, select on all sequences in schema public to anon, authenticated;
grant all on all sequences in schema public to service_role;

-- Funciones.
grant execute on all functions in schema public to anon, authenticated, service_role;

-- Default privileges: mismos grants para objetos creados a futuro por el rol que
-- corre las migraciones, para no repetir este problema en cada tabla nueva.
alter default privileges in schema public
  grant select, insert, update, delete on tables to anon, authenticated;
alter default privileges in schema public
  grant all on tables to service_role;
alter default privileges in schema public
  grant usage, select on sequences to anon, authenticated;
alter default privileges in schema public
  grant all on sequences to service_role;
alter default privileges in schema public
  grant execute on functions to anon, authenticated, service_role;
