# Límite de ONG por minuto del sondeo de Instagram

`/api/cron/instagram-sync` corre cada minuto y sondea las ONG activas con Instagram conectado: hasta `IG_SYNC_BATCH` (40) por corrida, ordenadas por `last_polled_at` (las nunca sondeadas primero), con concurrencia 4, `perTenantMs` 12 s y `budgetMs` 50 s. Una ONG que falla igual se marca como sondeada, así no acapara el turno.

## Medición (SIMULACIÓN, no hay Graph real)

`pnpm exec tsx scripts/measure-igsync.ts` corre `runFanout` con los parámetros de la ruta y una latencia fija por ONG (tiempo escalado 1/20). No mide la API de Graph, el costo del `handleEvent` ni el `backfillIgNames`: la latencia simulada es el costo total de una ONG.

| latencia Graph | ONG | con lote de 40 (ruta): ONG/min | sin tope de lote: ONG/min (presupuesto 50 s) |
|---|---|---|---|
| 200 ms | 10 | 10 | 10 |
| 200 ms | 40 | 40 | 40 |
| 200 ms | 100 | 40 | 100 |
| 200 ms | 200 | 40 | 200 |
| 800 ms | 10 | 10 | 10 |
| 800 ms | 40 | 40 | 40 |
| 800 ms | 100 | 40 | 100 |
| 800 ms | 200 | 40 | 200 |
| 2000 ms | 10 | 10 | 10 |
| 2000 ms | 40 | 40 | 40 |
| 2000 ms | 100 | 40 | 100 |
| 2000 ms | 200 | 40 | 100 |

Lectura: con la ruta tal cual, el techo son 40 ONG/min (el lote), con cualquier latencia simulada. Hasta 40 ONG con Instagram cada una se sondea una vez por minuto; con más, la rotación por `last_polled_at` reparte el turno (a 100 ONG, cada una se sondea cada ~3 minutos). Sin el tope de lote el techo lo da el presupuesto: ~4 x 50 s / latencia.

## Qué hacer al superar el límite

1. Subir `IG_SYNC_BATCH` solo si la latencia real de Graph lo permite (ver la última columna) y vigilar el `[instagram-sync] ONG con error` en los logs.
2. Bajar la frecuencia por ONG: cron cada 2 a 5 minutos en `vercel.json` (el webhook de Instagram es el camino principal; el sondeo es respaldo).
3. Pasar a cola (Vercel Queues): un mensaje por ONG, con reintentos y concurrencia propia, en lugar del fan-out dentro de una sola invocación.

La carga de tráfico web con N ONG (páginas públicas, ruteo por Host, aislamiento de marca) se mide aparte: `prueba-de-carga.md` (script `scripts/loadtest-ong.ts`, resultados locales y plantilla para el entorno del piloto). Esa prueba no cubre este cron.
