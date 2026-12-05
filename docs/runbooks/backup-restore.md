# Respaldo y restauración interinos

**Regla:** mientras Supabase esté en plan Free (sin backups automáticos ni PITR), **no hay datos reales de salud en esa base**. Antes de cargar datos reales: plan Pro con backups automáticos (ver `docs/superpowers/spikes/S6.md`).

## Respaldar
```bash
BACKUP_DATABASE_URL="<DATABASE_URL>" scripts/backup-local.sh "<DIRECTORIO_DESTINO>"
```
- Requiere `pg_dump` **17 o superior** (en macOS: `brew install postgresql@17`; el script lo busca solo). Con una versión menor que la del servidor falla.
- Genera `db-AAAAmmdd-HHMMSS.dump` (formato custom: esquemas `public`, `auth`, `storage`) y su `.sha256`.
- La URL de conexión de producción es un secreto: no se guarda en el repo ni en el historial de la terminal compartida.
- Los **archivos de Storage no están incluidos** (solo las filas de `storage`): copiarlos aparte hasta tener un respaldo propio de buckets (pendiente).
- Guardar el respaldo **cifrado** y fuera de la máquina (el destino lo define el responsable).

## Restaurar (ensayado el 2026-12-03 contra Supabase local)
```bash
createdb restore_test
psql restore_test -c "create extension if not exists btree_gist" -c "create extension if not exists pgcrypto"
pg_restore --no-owner --no-privileges -d restore_test <archivo.dump>
```
- Sin `btree_gist` falla el índice anti doble reserva de turnos.
- Un único error esperado y benigno: `schema "public" already exists`.

## Verificar
Comparar `select count(*)` de cada tabla de `public` entre origen y restauración. En el ensayo: **29 de 29 tablas idénticas** (con filas de prueba en `business_settings` y `suppliers`, luego borradas). Verificar también el `.sha256` (`shasum -a 256 -c`).

## Restaurar una sola ONG
Si hay que recuperar una ONG sin tocar a las demás, **no** se restaura el respaldo completo sobre la base viva: ver `restore-por-ong.md`. Las claves y su rotación: `rotacion-claves.md`. Incidentes: `incidente-aislamiento.md`.
