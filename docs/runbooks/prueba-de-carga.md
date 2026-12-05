# Prueba de carga con N ONG (Fase 7)

Script: `scripts/loadtest-ong.ts`. Plan y resumen puros (testeados): `src/lib/loadtest/plan.ts`.

## Qué hace

1. Crea N ONG de prueba `carga-<n>-<id>` con el alta real (`provisionTenant`; nombre visible `Carga <n> <id>`, que sirve de marca) y un presidente por ONG con email `@example.com` (sin correo: el enlace de invitación no se envía).
2. Dispara el escenario contra `--base-url`, una conexión por pedido con el `Host` de cada ONG (`<slug>.<MIONG_ROOT_DOMAIN>`): `public` = `GET /`, `admin` = `GET /admin` sin sesión (mide el ruteo y la redirección al login, **no** un panel autenticado), `webhook` = `POST /api/webhooks/meta/<clave inexistente>` (mide la resolución de la clave y el 404, **no** el procesamiento de un mensaje firmado).
3. Mide p50/p95/p99 y error (sin respuesta o 5xx; un 4xx esperado no cuenta).
4. **Verifica aislamiento**: ninguna respuesta de una ONG puede contener la marca de otra, y la portada de cada ONG tiene que contener la propia. Cualquier cruce hace fallar la corrida (código de salida 1).
5. Al final (también con Ctrl+C o ante un error) cancela con retención 0 y purga cada ONG con `changeTenantStatus` + `purgeTenant`.

Limitaciones: la purga deja la fila de `tenants` (`cancelled`, con `purged_at`) y su slug reservado, y el log de auditoría es de solo agregar. Por eso el `<id>` aleatorio del slug: repetir corridas no choca. En una base local descartable se limpia con `pnpm db:reset`.

## Cómo correrla (solo local)

```bash
pnpm db:start
# servidor de la app con el entorno local (mismo patrón que scripts/e2e-f3.sh): MIONG_ROOT_DOMAIN=localhost,
# PLATFORM_HOST, TENANT_HEADER_SECRET, TENANT_DB_MODE=filter y las claves de `pnpm exec supabase status -o env`
pnpm exec tsx --conditions=react-server scripts/loadtest-ong.ts --tenants 20 --rps 20 --seconds 60 --base-url http://127.0.0.1:3231
```

Opcionales: `--mix public=70,admin=20,webhook=10` (valores por defecto), `--root-domain localhost`. Las credenciales salen del entorno o de `supabase status` y no se imprimen.

El script **se niega** si la URL de Supabase o `--base-url` no son `127.0.0.1`, `localhost` o `[::1]`. Contra un destino hospedado exige `--yes-hosted --target-host <host exacto>`, y todo destino no local tiene que ser ese host. Antes de apuntar a un entorno hospedado: respaldo, acordar la ventana y sabiendo que crea y purga ONG reales de prueba (el pool de conexiones y los límites del plan Free de Supabase son parte de lo que se quiere medir).

## Umbrales de go/no-go sugeridos

| Medida | Umbral |
|---|---|
| p95 de las páginas públicas | < 800 ms |
| Error (sin respuesta o 5xx) | < 1 % |
| Cruces de marca | **0** (cualquiera es no-go) |
| Limpieza | N de N ONG purgadas |

Los umbrales se evalúan sobre una corrida contra un entorno comparable al del piloto (build de producción, `next start`, Supabase del plan que se va a usar), **no** sobre `next dev` local.

## Plantilla de resultados (para el entorno del piloto)

| Fecha | Entorno | N ONG | rps | segundos | p50 ms | p95 ms | p99 ms | Error % | Conexiones del pool (pico) | Cruces de marca | Notas |
|---|---|---|---|---|---|---|---|---|---|---|---|
| | | | | | | | | | | | |

Para completar junto con la tabla:

- Notas de P9 (decisión de plan y capacidad): consumo de CPU y memoria del proyecto, latencia de la base, cualquier 429 o 5xx.
- Límites de Supabase Free a verificar con la documentación vigente: conexiones directas y del pooler, ancho de banda, tamaño de base, pausa por inactividad, sin backups automáticos (ver `backup-restore.md`).
- Crons: la carga no cubre `instagram-sync` ni `inactividad`; su techo está en `limite-ong-por-minuto.md`.

## Resultados locales (no representativos)

Corridas del 2026-12-05 en la máquina de desarrollo: Supabase local, `next dev` (Turbopack, compila bajo demanda, un solo proceso), `TENANT_DB_MODE=filter`, 5 ONG, cliente y servidor en la misma máquina. **No sirven para decidir capacidad**: solo prueban que el script, el aislamiento y la limpieza funcionan.

| N ONG | rps | s | p50 ms | p95 ms | p99 ms | Error % | Cruces | Limpieza |
|---|---|---|---|---|---|---|---|---|
| 5 | 5 | 10 | 113 | 128 | 139 | 0,00 | 0 | 5 de 5 |
| 5 | 20 | 15 | 3947 | 9250 | 9470 | 0,00 | 0 | 5 de 5 |

Por tipo en la primera corrida (50 muestras): público p95 131 ms (n=35), admin sin sesión p95 5 ms (307 al login), webhook sin clave p95 72 ms (404). En la segunda, el servidor `next dev` se saturó (la cola de pedidos crece: la duración real fue 24 s para un escenario de 15 s), así que su p95 mide el límite de `next dev`, no de la aplicación. La prueba real contra el entorno del piloto sigue pendiente.
