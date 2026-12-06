# Portal de ingreso con cupo limitado — diseño

Fecha: 2026-12-06 · Estado: pendiente de aprobación

## Intención

Durante el lanzamiento se habilitan como máximo **30 ingresos** al sitio público. Se quiere que entrar se sienta privado, exclusivo y *contado*: un portal inmersivo en 3D donde cada visitante "gasta" un ingreso con Nombre y Apellido más un checkbox "soy humano", y ve en tiempo real cómo el cupo se agota. Al cruzar, entra directo a la web y se lo empuja prioritariamente al formulario de asociación (`/asociarme`).

## Objetivos

- Sensación real de escasez y exclusividad: contador en vivo, parte del mundo 3D y no un número pegado.
- Experiencia premium: mundo 3D interactivo, transición con fade, formulario con microinteracciones.
- Cupo **estricto**: nunca más de N ingresos gastados, ni con clicks simultáneos.
- Quien ya gastó un ingreso vuelve a entrar desde el mismo dispositivo sin gastar otro.
- Coherente con la landing actual (paleta `pub-night` verde + lima, niebla verde, Oswald/Bricolage).
- Degrada con gracia: sin WebGL, dispositivo flojo o `prefers-reduced-motion` se usa la versión B (CSS 3D + GSAP).

## No-objetivos

- No es autenticación ni cuenta de usuario: no hay contraseña ni sesión de Supabase para el visitante.
- No reemplaza el flujo de asociación; solo lo precede y lo pre-llena con el nombre.
- No hay video pregrabado ni modelos 3D externos en esta fase (escena procedural).
- No bloquea páginas legales (`/privacidad`, `/terminos`, `/eliminar-datos`), `/login`, `/admin`, `/plataforma`, `/invitacion`, `/recuperar`, `/api`.

## Anti-objetivos (fallaría aunque "funcione")

- Que un bot o un script consuma los 30 cupos en segundos.
- Que el portal rompa el SEO o el cacheo del sitio para quienes ya entraron.
- Que el 3D haga inusable el sitio en celulares viejos.
- Que se pase de 30 por una condición de carrera.

## Restricciones del proyecto

- Next.js 16 (ver `AGENTS.md`: leer `node_modules/next/dist/docs/` antes de codear). El middleware ahora es `src/proxy.ts` y corre en Node.js.
- **Multi-tenant (MiONG):** el cupo y los ingresos pertenecen a un `tenant_id`; el proxy ya resuelve el tenant por host. El portal solo aplica a hosts de ONG, no al host de plataforma.
- Server Actions limitadas a 1 MB; Supabase con RLS por tenant; migraciones numeradas (la próxima es `0057`).
- Copy en es-AR rioplatense; texto sobre secciones oscuras con `text-pub-on-night` explícito.

## Enfoques considerados

| | Enfoque | Costo / límite |
|---|---|---|
| **A (elegido)** | 3D real con three.js vía React Three Fiber, escena procedural | Dependencia nueva (~150 KB gzip, cargada solo en el portal); cuidar rendimiento móvil |
| **B (respaldo de A)** | Falso 3D con CSS 3D + GSAP, capas con fotos del cliente | Menos "mundo", más "efecto"; sin dependencias |
| C (descartado) | Video pregrabado (Kling/Veo) avanzado por click | No interactivo, pesado; ya diferido antes |

Decisión del usuario: **A con B de respaldo.** B se activa sin WebGL, con dispositivo flojo (heurística de memoria/núcleos y primeros frames) o `prefers-reduced-motion`.

## Diseño

### La experiencia

Un pasillo oscuro con niebla verde. Al fondo, una puerta con luz. Un arco de **N orbes** (uno por cupo): encendido = libre, apagado = gastado. Debajo, el formulario premium: Nombre, Apellido, checkbox "soy humano" y botón de entrada. Texto del contador: "Quedan 17 de 30".

Al enviar: el orbe del visitante se enciende y se consume, la cámara avanza hacia la puerta, fade a verde y aterriza en `/asociarme` con el nombre pre-llenado. Cuando el cupo se agota, el portal queda en estado "Cupo completo" (sin formulario) con opción de dejar el contacto para una próxima tanda.

Mouse (escritorio) o giroscopio/touch (celular) mueven la cámara con parallax suave. Los orbes que se apagan por otros visitantes lo hacen en vivo, con animación.

### Datos (Supabase, migración `0057`)

- `access_portal_config`: `tenant_id`, `capacity` (30), `enabled` (bool). Cambiable por el admin.
- `access_entries`: `id`, `tenant_id`, `seq` (1..capacity), `first_name`, `last_name`, `token_hash`, `ip_hash`, `claimed_at`. `unique (tenant_id, seq)` y `unique (tenant_id, token_hash)`.
- RPC `claim_access(...)` **atómica** (`security definer`): bloquea la fila de configuración, verifica `count < capacity`, inserta con el siguiente `seq`. Devuelve el cupo asignado o `full`.
- RPC pública de solo lectura `access_remaining(tenant)` → `{capacity, taken}` y los `seq` ocupados (sin nombres).
- Realtime: el portal se suscribe a cambios para apagar orbes en vivo. Los nombres nunca viajan al cliente público (solo el número de cupo ocupado, vía la vista/RPC o un canal de broadcast emitido por el servidor).
- RLS: lectura/escritura directa de `access_entries` denegada a anon; todo pasa por RPC o Server Action con service role.

### Servidor

- Server Action `claimAccess` (zod): valida nombre/apellido (2–60 caracteres, sin HTML), checkbox, campo trampa (honeypot) vacío y tiempo mínimo de llenado. Límite por IP (hash) y por dispositivo. Llama al RPC.
- Éxito: setea cookie `httpOnly`, `secure`, `sameSite=lax`, firmada (HMAC con secreto de entorno), con `tenant_id`, `seq` y vencimiento largo. Guarda solo el hash del token en base.
- Nombre pre-llenado para `/asociarme`: cookie corta aparte (no firmada con datos sensibles más allá del nombre) o parámetro leído en el servidor; el builder elige lo más simple y seguro.

### Compuerta (gate)

En `src/proxy.ts`, después de resolver el tenant: si el host es de una ONG con `enabled = true`, la ruta es pública (no exenta) y no hay cookie válida → redirigir a `/portal`. Con cookie válida pasa sin tocar nada. Considerar que el portal desactiva el cacheo compartido solo para quien no tiene cookie. `/portal` mismo es exento. Si el portal está deshabilitado o el cupo se cerró y hay cookie, nunca se bloquea a quien ya entró.

### Front

- Ruta `src/app/(public)/portal` (o grupo propio sin header/footer del sitio). Carga **dinámica** (`next/dynamic`, `ssr: false`) del canvas R3F para no pesar en el resto del sitio.
- Componentes: `PortalScene` (A), `PortalSceneFallback` (B), `PortalForm` (formulario premium, compartido), `OrbArc`/`SlotCounter`.
- Detección de capacidad: WebGL disponible, `deviceMemory`/`hardwareConcurrency`, medición de FPS en los primeros segundos; si cae, cambia a B sin recargar.
- Accesibilidad: el formulario es HTML real encima del canvas (no dentro), navegable por teclado, con `aria-live` para el contador; con `prefers-reduced-motion` no hay travelling, solo fade.

### Admin

Pantalla simple en `/admin/ajustes`: ver capacidad y ocupados, subir/bajar capacidad, activar/desactivar el portal, ver la lista de ingresos (nombre, fecha) y liberar un cupo.

## Fases (cada una usable por sí sola)

1. **Prototipo visual descartable** en `/portal` con contador simulado (sin backend ni gate): escena A + fallback B + formulario + transición. Sirve para aprobar el look.
2. **Backend + compuerta**: migración `0057`, RPC atómica, Server Action, cookie firmada, proxy, Realtime, anti-abuso.
3. **Admin + estado "cupo completo"** + pre-llenado de `/asociarme`.

## Qué queda a criterio del builder

- Forma exacta de la escena (geometrías, luces, shaders de niebla), siempre dentro de la paleta y con presupuesto de rendimiento móvil.
- Mecanismo de pre-llenado del nombre hacia `/asociarme`.
- Mecanismo de límite por IP (tabla vs. cache) y valores exactos.
- Canal Realtime vs. polling corto como alternativa si Realtime complica el aislamiento por tenant.
- Copy final del portal en es-AR.

## Supuestos míos (a validar)

- La compuerta cubre todo el sitio público salvo las exenciones listadas.
- El cupo es **por ONG** (tenant), con capacidad inicial 30.
- "Humano" se resuelve con checkbox + honeypot + límites, sin captcha de terceros en esta fase (se puede sumar Turnstile después).
- Un dispositivo = un ingreso; borrar cookies permite gastar otro (aceptado: no hay cuenta).

---

## Addendum (2026-12-06, tras revisar el prototipo): el mundo pasa a ser "El invernadero de noche"

**Por qué:** el pasillo de grilla se leía 2D y pixelado. El usuario pidió un universo 3D temático real que transmita "entrada/ingreso", sin fantasía ni exceso. Entre tres direcciones (invernadero, club privado, herbario) eligió el **invernadero de noche**, "full 3D real".

**La escena A (reemplaza al pasillo):**
- *Afuera:* sendero de grava entre plantas bajo niebla, cielo nocturno con estrellas y luna fría, luciérnagas, farolas en el camino.
- *El invernadero:* estructura de hierro con techo a dos aguas y paños de vidrio con reflejos; puerta doble de vidrio al frente con luz cálida que se derrama.
- *Adentro (visto a través del vidrio):* canteros con follaje tropical y **los 30 cupos como 30 faroles** colgados del cumbrero en dos hileras: libre = luz cálida; gastado = apagado; el del visitante = pulsa más fuerte.
- *Entrada:* al enviar, la cámara recorre el sendero, las puertas se abren, cruza al interior luminoso y funde. Con el formulario HTML encima, igual que ahora.
- *Calidad:* render hasta 2x en escritorio, materiales con iluminación (PBR), entorno procedural (sin descargar HDR), niebla exponencial, bloom, viñeta y grano leve, tone mapping ACES. Sin modelos externos: todo procedural (geometría en código, follaje instanciado, semilla fija) para no depender de licencias ni de peso de assets.
- *Rendimiento:* en celular (puntero táctil) se baja densidad de follaje y se apagan los efectos caros; si el FPS no alcanza, sigue cayendo a B.

**Cambios de dependencias:** `@react-three/drei`, `@react-three/postprocessing`, `postprocessing`.

**Fuera de alcance de esta ronda:** rehacer la escena B (queda como está; idea pendiente: capas con parallax usando las fotos del cliente) y todo el backend (fases 2 y 3).
