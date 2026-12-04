# Dominios propios y subdominios de las ONG (MiONG Fase 3)

Cada ONG se sirve por `slug.miong.com.ar` (subdominio) y, si lo pide, por un dominio propio. El host de plataforma (`PLATFORM_HOST`, hoy `app.miong.com.ar`) es privado, con `noindex`. Cualquier otro host responde un 404 uniforme. Este runbook cubre lo que hay que configurar y los pasos de alta.

## Variables de entorno (solo Production)

| Variable | Qué es | Dónde se consigue |
|---|---|---|
| `VERCEL_API_TOKEN` | Token de la API de Vercel para dar de alta y verificar dominios del proyecto. Es **`VERCEL_API_TOKEN`**, no `VERCEL_TOKEN`. | Vercel → Account Settings → Tokens, creado con la sesión del usuario y con alcance al equipo del proyecto. Se muestra una sola vez. |
| `VERCEL_PROJECT_ID` | Id del proyecto de Vercel (`prj_…`). | Vercel → proyecto → Settings → General. |
| `VERCEL_TEAM_ID` | Id del equipo (`team_…`). Opcional si el proyecto es personal. | Vercel → Team Settings → General. |

Reglas:

- Solo en el entorno **Production** de Vercel. No van en Preview ni en `.env.local`: en desarrollo y tests la app usa un proveedor falso (`FakeDomainProvider`) y nunca llama a Vercel.
- En producción, si faltan `VERCEL_API_TOKEN` o `VERCEL_PROJECT_ID`, el alta de dominios **falla cerrado** (error al abrir Ajustes → Dominios). No hay fallback.
- El token es un secreto: no se pega en chats, tickets ni logs. Si se filtra, se revoca en Vercel y se crea otro.
- También hacen falta `MIONG_ROOT_DOMAIN`, `PLATFORM_HOST` y `TENANT_HEADER_SECRET`: ver la sección "Fase 3" de `despliegue-fase-1.md`.

## DNS comodín `*.miong.com.ar` (acción del usuario, S4)

Para que `slug.miong.com.ar` funcione sin dar de alta cada subdominio hay que delegar el DNS de `miong.com.ar` a Vercel:

1. En el registrador de `miong.com.ar`, cambiá los nameservers a los de Vercel (`ns1.vercel-dns.com` y `ns2.vercel-dns.com`).
2. En Vercel → Domains, agregá `miong.com.ar` al proyecto y también `*.miong.com.ar` (el comodín exige nameservers de Vercel para emitir el certificado).
3. Esperá la propagación y comprobá `dig +short the-green-god.miong.com.ar` (tiene que resolver a Vercel).
4. El host de plataforma `app.miong.com.ar` es un subdominio como cualquier otro del comodín. La raíz y `www.miong.com.ar` responden 404 hasta que haya sitio institucional (ruling de la fase).

Hasta que esto esté hecho, el ruteo por subdominio solo se puede probar en local con `*.localhost` (`the-green-god.localhost`). Eso es lo único que se probó en la Fase 3.

## Alta de un dominio propio, paso a paso

La hace el Presidente de la ONG en **Ajustes → Dominios** (permiso `dominios`).

1. Escribir el dominio (por ejemplo `www.laong.org`). Se normaliza a minúsculas; no se aceptan IP, `localhost`, dominios de MiONG, nombres con puerto ni más de 239 caracteres.
2. La app da de alta el dominio en el proyecto de Vercel y muestra **un TXT de verificación**: nombre `_miong-verify.<dominio>`, valor `miong-verify=<token>`. El token se muestra **una sola vez** (en la base queda solo su hash). Si se pierde, se vuelve a agregar el dominio pendiente y el token rota.
3. En el DNS del dominio, cargar el TXT y el registro que muestre la pantalla (CNAME a `cname.vercel-dns.com` para subdominios, o los A recomendados para un apex).
4. Apretar **Verificar ahora**. La app comprueba el TXT por DNS y le pide a Vercel que verifique el dominio. Si todo está bien, el estado pasa a `verified` y el dominio empieza a resolver a la ONG.
5. Opcional: marcarlo como primario (solo un dominio verificado puede serlo; la base lo exige con un CHECK).

Detalles útiles:

- Un dominio `pending` que nadie toca por 14 días vence y se borra. Si otra ONG lo reclama mientras está pendiente de la primera, el reclamo es atómico: gana la dueña real del DNS que cargue su propio TXT.
- Solo los dominios `verified` resuelven (ruling de la Task 21).
- Cada alta y cada baja invalida la caché de hosts de la ONG; la caché por proceso tiene un TTL de 30 s, así que un cambio puede tardar hasta 30 s en verse en otra instancia.

## Alta del dominio de The Green God (cuando cambie su DNS, Q-A)

TGG hoy se sirve por su dominio actual y no está cargado como dominio propio. Cuando el usuario pueda tocar su DNS:

1. Con la sesión de TGG, Ajustes → Dominios → agregar el dominio actual.
2. Cargar el TXT y el CNAME/A que muestre la pantalla en el DNS del dominio y verificar.
3. Antes de marcarlo primario, comprobar con `curl -sI https://<dominio>/` que responde 200 y que `/admin` redirige al login.
4. Verificar también `https://the-green-god.miong.com.ar` (requiere el DNS comodín de arriba).
5. Confirmar cookies host-only (`Set-Cookie` sin `Domain=`) y `Vary: Host` + `private, no-store` donde corresponda (`cache-fase-3.md`).

Esta es la parte **pendiente de staging con DNS real**: ver `FASE-3-INFORME.md`.

## Si un dominio queda `misconfigured`

`misconfigured` significa que Vercel ya no ve el DNS apuntando bien (se borró o cambió un registro). El dominio **deja de resolver** a la ONG por ese host; el subdominio `slug.miong.com.ar` sigue andando.

1. Entrá a Ajustes → Dominios y mirá los registros pedidos; compará con el DNS real (`dig +short <dominio>`, `dig +short TXT _miong-verify.<dominio>`).
2. Corregí el registro que falte o sobre y apretá **Verificar ahora**.
3. Si el dominio era el primario, queda primario aunque esté `misconfigured` (diferido, F6): elegí otro primario o corregí el DNS.
4. Si el cambio de proveedor de DNS fue intencional, borrá el dominio y volvelo a agregar.
5. Si Vercel responde error al verificar (timeout, 5xx), la pantalla muestra un error genérico; esperá y reintentá. El token no se loguea.

## Qué falta (F6/F7)

Re-chequeo periódico de los TXT de dominios ya verificados, límite de "Verificar ahora" por ONG y rechazo de TLD reservados (`.local`, `.internal`, `.test`, `.onion`) están diferidos.
