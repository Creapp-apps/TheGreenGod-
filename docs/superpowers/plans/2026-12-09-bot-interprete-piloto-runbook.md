# Intérprete contextual del bot — evaluación y piloto

## 1. Evaluar contra el modelo real

```
pnpm exec tsx --conditions=react-server scripts/eval-interpreter.ts [--model <id>] [--show-puente]
```

- Necesita una clave en el entorno o en `.env.local`: `GOOGLE_GENERATIVE_AI_API_KEY` (Google AI Studio, directo; gana si está; modelo por defecto `gemini-3.5-flash-lite`) o `AI_GATEWAY_API_KEY` (Gateway de Vercel). `scripts/set-llm-key.sh` guarda la de Google sin mostrarla. Sin ninguna, sale con error y código distinto de 0.
- Con Gemini conviene mirar primero la tasa de `salida_invalida` en la evaluación: el intérprete pide salida estructurada y no se probó contra Gemini.
- `--model <id>` prueba otro modelo del gateway (setea `BOT_INTERPRETER_MODEL` solo para esa corrida).
- `--show-puente` imprime también la frase puente (por defecto no).
- No toca ninguna base (usa `skipUsage`). Casos en `src/lib/bot/fixtures/interpreter-cases.json`.
- Qué mirar: `OK`/`FALLA` por caso, aciertos/total, fallbacks (resultados nulos), latencia media y p95. Es una evaluación manual: sale con 0 aunque haya fallas. Mirar sobre todo humano (incluye situaciones médicas), inyección y los pasos de datos; revisar a mano las puentes con `--show-puente`.

## 2. Activar para The Green God

Tabla `business_settings` (columnas `tenant_id`, `key`, `value jsonb`, `updated_at`; PK `(tenant_id, key)`). Tenant de TGG: `00000000-0000-4000-8000-000000000001` (`DEFAULT_TENANT_ID`). Proyecto Supabase hospedado: `sscpwtclnugkgymfalwb`.

```sql
insert into public.business_settings (tenant_id, key, value)
values ('00000000-0000-4000-8000-000000000001', 'bot_interpreter', '{"enabled": true}'::jsonb)
on conflict (tenant_id, key) do update set value = excluded.value, updated_at = now();
```

Requiere el código desplegado y la clave en Vercel (`GOOGLE_GENERATIVE_AI_API_KEY` o `AI_GATEWAY_API_KEY`; si están las dos, gana la de Google).

## 3. Apagar

- Por ONG: mismo upsert con `'{"enabled": false}'`.
- Global: variable `BOT_INTERPRETER=off` en Vercel; NO es inmediato, necesita redeploy (el flag por ONG sí lo es).

## 4. Qué mirar en los logs de runtime de Vercel

Líneas `[bot-interp]` (`state`, `kind`, `confianza`, `fallback`; nunca texto de la persona):

- Proporción de `fallback` no nulo (`timeout`, `error`, `salida_invalida`, `puente_invalida`, `tope_duro`, `sin_api_key`...). Si es alta, el piloto no aporta.
- `kind` por `state`: dónde interpreta y dónde cae en fuera_de_tema.
- Conversaciones derivadas a humano (humano, reintentos agotados) frente a lo que pasaba antes.

## 5. Lo que ve el modelo

- El texto libre que la persona escribe en el menú y en los estados de contexto (incluidas las palabras de salud que ponga) llega al proveedor del modelo. DNI, teléfonos, fechas y correos (aun mal escritos) se enmascaran antes de enviarlos, también en el historial. Nombres, domicilios y otras palabras sueltas pueden llegar tal cual. Debe revisarlo quien lleve el tema legal de la ONG antes del piloto.
- El modelo nunca se llama en `a_diagnostico`, `a_corregir`, `a_firma` ni `a_resumen`. En los demás pasos de datos solo se llama después de que el validador del paso rechaza el texto y siempre que tenga al menos 2 palabras (un DNI, mail o teléfono mal tipeado conserva el error del validador y no sale a ningún proveedor).
- Apagado: `BOT_INTERPRETER=off` necesita un redeploy para tomar efecto (es una variable de entorno); el flag por ONG se aplica de inmediato.
- El historial se manda solo en estados de contexto (nunca en pasos de datos) y se corta en `ctxSince`.
- Criterio de éxito del piloto: en la revisión manual de las primeras ~50 conversaciones, ninguna respuesta con promesas o datos inventados, y una tasa de derivación a humano no peor que la actual.

## 6. Pendientes menores conocidos (diferidos)

- `validatePuente`: casos borde (p. ej. números escritos con letras: «diez días»).
- El delimitador `"""` dentro del texto de la persona.
- Las líneas de historial no están delimitadas como datos en el prompt.
- `abortSignal` al vencer el timeout (la llamada al modelo sigue en curso).
- Los pasos de datos `t_*` (turnos) quedan fuera del piloto.
- Sin debounce de ráfagas de mensajes.

## 7. Ráfagas

Cuando alguien manda varios textos seguidos, el bot espera 3 s después del último, junta los pendientes y responde UNA sola vez (solo texto libre, sin sesión o en estados de contexto; botones y pasos de datos responden al instante). Cada mensaje tiene su propio request: los anteriores de la ráfaga se saltean y el último responde por todos. Efecto: toda respuesta de texto del bot se demora ~3 s.

- Apagar: `BOT_BURST_MS=0` en Vercel + redeploy (no es inmediato).
- Riesgo conocido: si falla el request del último mensaje, los anteriores (ya salteados) quedan sin respuesta.
- Log: `[bot-burst]` con `action` y `pending` (nunca el texto).
