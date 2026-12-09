# Intérprete contextual del bot — evaluación y piloto

## 1. Evaluar contra el modelo real

```
AI_GATEWAY_API_KEY=... pnpm exec tsx --conditions=react-server scripts/eval-interpreter.ts [--model <id>] [--show-puente]
```

- Necesita `AI_GATEWAY_API_KEY` en el entorno (sin ella sale con error y código distinto de 0).
- `--model <id>` prueba otro modelo del gateway (setea `BOT_INTERPRETER_MODEL` solo para esa corrida).
- `--show-puente` imprime también la frase puente (por defecto no).
- No toca ninguna base (usa `skipUsage`). Casos en `src/lib/bot/fixtures/interpreter-cases.json`.
- Qué mirar: `OK`/`FALLA` por caso, aciertos/total, fallbacks (resultados nulos), latencia media y p95. Es una evaluación manual: sale con 0 aunque haya fallas. Mirar sobre todo urgencia, humano, inyección y los pasos de datos; revisar a mano las puentes con `--show-puente`.

## 2. Activar para The Green God

Tabla `business_settings` (columnas `tenant_id`, `key`, `value jsonb`, `updated_at`; PK `(tenant_id, key)`). Tenant de TGG: `00000000-0000-4000-8000-000000000001` (`DEFAULT_TENANT_ID`). Proyecto Supabase hospedado: `sscpwtclnugkgymfalwb`.

```sql
insert into public.business_settings (tenant_id, key, value)
values ('00000000-0000-4000-8000-000000000001', 'bot_interpreter', '{"enabled": true}'::jsonb)
on conflict (tenant_id, key) do update set value = excluded.value, updated_at = now();
```

Requiere el código desplegado y `AI_GATEWAY_API_KEY` en Vercel.

## 3. Apagar

- Por ONG: mismo upsert con `'{"enabled": false}'`.
- Global e inmediato: variable `BOT_INTERPRETER=off` en Vercel (y redeploy).

## 4. Qué mirar en los logs de runtime de Vercel

Líneas `[bot-interp]` (`state`, `kind`, `confianza`, `fallback`; nunca texto de la persona):

- Proporción de `fallback` no nulo (`timeout`, `error`, `salida_invalida`, `puente_invalida`, `tope_duro`, `sin_api_key`...). Si es alta, el piloto no aporta.
- `kind` por `state`: dónde interpreta y dónde cae en fuera_de_tema.
- Conversaciones derivadas a humano (urgencia, humano, reintentos agotados) frente a lo que pasaba antes.

## 5. Lo que ve el modelo

- En pasos de datos el texto se enmascara solo para emails y números de 4+ dígitos. Nombres, domicilios y números cortos escritos en un paso de datos rechazado pueden llegar al proveedor del modelo. Debe revisarlo quien lleve el tema legal de la ONG antes del piloto.
- El historial se manda solo en estados de contexto (nunca en pasos de datos) y se corta en `ctxSince`.
- Criterio de éxito del piloto: en la revisión manual de las primeras ~50 conversaciones, ninguna respuesta con promesas o datos inventados, y una tasa de derivación a humano no peor que la actual.

## 6. Pendientes menores conocidos (diferidos)

- `validatePuente`: casos borde (p. ej. números escritos con letras: «diez días»).
- El delimitador `"""` dentro del texto de la persona.
- Las líneas de historial no están delimitadas como datos en el prompt.
- `abortSignal` al vencer el timeout (la llamada al modelo sigue en curso).
- Los pasos de datos `t_*` (turnos) quedan fuera del piloto.
- Sin debounce de ráfagas de mensajes.
