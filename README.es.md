# Quill

**[English](README.md) · [Español](README.es.md)**

Un cliente pequeño de [Nostr](https://nostr.com), **pensado primero para el texto**, que **te dice por qué oculta cosas**.

En marcha en **<https://quill.hivescope.xyz>**. Pega un `npub` para leer; conecta un firmador NIP-46 ([Amber](https://github.com/greenart7c3/Amber) o [Primal](https://primal.net) en Android, [Clave](https://clave.casa) en iPhone, o un bunker propio; o una extensión NIP-07 del navegador como nos2x, Sidecar o Alby en un ordenador) para reaccionar, responder y escribir. Quill nunca ve tu clave privada.

![Quill en un móvil: el feed de la gente que sigues, las menciones con lo que el filtro ocultó y por qué, y los ajustes del filtro](docs/screenshot.es.png)

En un ordenador las tres pestañas van una al lado de otra, y un hilo, una cuenta o una lista se abre en el sitio de Yo (nunca en una cuarta columna):

![Quill en un ordenador: Feeds y Menciones, con el hilo de una nota abierto en el sitio de Yo](docs/screenshot.es.desktop.png)
<sub>Capturas con datos de demostración (cuentas inventadas), no personas reales.</sub>

## Tres promesas

1. **El texto primero.** No se carga nada externo sin que lo pidas: un enlace a una imagen muestra un botón «Mostrar imagen · sitio» y solo al tocarlo se carga, directamente de ese sitio (Quill no guarda copia; un ajuste opcional carga solas las de la gente que sigues y las de lo que comparten o citan, y las de un artículo que abres se cargan solas; los archivos de vídeo tienen un botón «Mostrar vídeo» y nunca se cargan solos); ni vídeo, ni vistas previas de enlaces, ni fotos de perfil de otros servidores salvo que las actives para la gente que sigues (si no, los avatares se dibujan a partir de la clave y el nombre de la cuenta). Los enlaces se muestran como texto con la dirección completa a la vista, y solo se abren cuando haces clic. Lo hace cumplir el navegador, no solo el código: la página lleva una política de seguridad (CSP) que permite su propio script, estilo e iconos, y conexiones `wss://` a los relés, y nada más.
2. **Ligero.** Una página estática, sin servidor propio, con unos 60 KB de JavaScript (comprimido).
3. **Un filtro que se explica.** Nada se oculta en silencio. Cada nota oculta se pliega en una línea que dice qué regla la ocultó y qué vio la regla, y con un toque se muestra. Un contador te dice cuánto se ocultó y por qué.

## Cómo decide el filtro

Cada nota recibe un *veredicto* (`src/core/verdict.ts`): visible u oculta, por qué regla y con qué números. Por orden de prioridad:

| Regla | Oculta cuando | No se aplica nunca a |
|---|---|---|
| cuenta o palabra silenciada | tú la silenciaste | — |
| texto repetido | la mayoría de las notas de una clave son un texto que también publican otras claves (3 o más palabras, o un enlace) | tú, la gente que sigues |
| ráfaga | 5 o más notas en un minuto | tú, la gente que sigues |
| solo enlaces | 3 o más notas, casi todas con enlaces | tú, la gente que sigues |
| fuera de tu red | a más de N saltos en el grafo de seguimiento (por defecto 2) | tú, la gente que sigues |

Principios: la conducta es una prueba, **la falta de datos no lo es** (una clave sin perfil, o un grafo de seguimiento que aún no ha cargado, nunca ocultan nada por sí solos); a quien tú elegiste nunca se le oculta por su conducta; un saludo corto repetido por muchas claves es un saludo, no spam. Cada regla se puede apagar. Las reglas salen del triaje de [nostrclaw](https://github.com/rzazo24/nostrclaw).

## Qué hace

- **Feeds** (con lo que comparte la gente que sigues, juzgado por el filtro como todo lo demás, y sus respuestas si las activas en Ajustes, cada una con a quién contesta; un interruptor **Seguidos | Red | Popular | Destacadas** lo amplía a las notas de la gente a la que ellos siguen, cada una diciendo quién sigue a su autor, a notas de cualquiera a las que tus seguidos reaccionaron o compartieron en las últimas 24 horas, cada una diciendo quién, o a Destacadas: notas con sustancia (40+ palabras propias) de los dos últimos días que tus seguidos comentaron, citaron o compartieron, donde la conversación pesa más que los «me gusta»), **Menciones** (donde el filtro se gana el sueldo), **Yo** (tu cuenta y tu descripción, editable con un firmador — solo cambia la descripción, el resto de tu perfil se queda como está —, tu conexión con Clave, los ajustes del filtro y tus propias notas) y cualquier **hilo**.
- **Notificaciones dentro de la app**: un número en *Menciones*, las notas nuevas marcadas, una lista de quién reaccionó a tus notas o las compartió y de tus seguidores nuevos (cuentas que no se habían visto siguiéndote en una visita anterior; es seguidor quien tiene tu nombre en su lista de seguidos más reciente, y se nota quién deja de seguirte). Yo muestra a cuántos sigues (exacto) y aproximadamente cuántos te siguen (~: no hay un contador oficial y cada app cuenta a su manera).
- **Tus notas a salvo** (Ajustes): comprueba qué relés tienen cada una de tus notas y artículos, copia las que faltan a los relés que elijas, por lotes, tal cual, con su firma (no se vuelve a firmar nada), y descarga un archivo con todo lo que has publicado (notas, artículos, perfil y listas) que cualquier relé acepta de nuevo.
- **Lo que recibieron tus notas**: bajo cada nota tuya, dondequiera que aparezca (Yo, Feeds, Menciones, un hilo), números pequeños con las reacciones, reposts y respuestas que recibió (nadie cuenta dos veces; ni tú ni tus cuentas silenciadas contáis).
- **Borradores**: lo que escribes se guarda en el dispositivo mientras escribes y vuelve al abrir el mismo cuadro.
- **Zaps** que reciben tus notas (⚡ sats, y quién los mandó) en los números bajo cada nota tuya, dondequiera que aparezca.
- **Zaps y número de respuestas en las notas de los demás** también (nunca su número de reacciones o reposts).
- **Traducir notas, y tu borrador antes de publicar** (en la revisión: la traducción sustituye el texto, para leerla antes de firmar), con tu propia clave de IA (API compatible con OpenAI: DeepSeek, OpenAI, OpenRouter, Mistral…), desactivado de serie: el navegador manda el texto de la nota directamente a ese proveedor tras preguntar una vez; la clave se queda en el dispositivo; como mucho 50 al día.
- **Mandar zaps** con tu propio monedero mediante Nostr Wallet Connect (NIP-47): la cadena de conexión se guarda solo en ese dispositivo, con un aviso claro de que puede gastar; se comprueba que la factura pide exactamente la cantidad elegida antes de que el monedero la pague.
- **Fotos** (desactivado de serie; Ajustes › Fotos): la foto se vuelve a dibujar en el navegador, lo que elimina lo que añade la cámara (como el lugar donde se hizo), se reduce y se sube directamente desde el navegador a un servidor Blossom, el tuyo (tu lista kind 10063) o uno que elijas y puedas publicar como tu lista. Tu firmador firma un permiso para esa única subida, que nunca se publica; la nota lleva la dirección y una etiqueta `imeta`. Quill no aloja nada. Con dos servidores en tu lista, guarda también una copia en el segundo y la nombra en la nota (`fallback`).
- **Una foto que no carga** se puede buscar en otros servidores del autor por su huella (BUD-03, y las copias `fallback` de la propia nota, NIP-92), solo cuando pulsas el botón: cada servidor que se prueba ve tu IP. Las direcciones `blossom:` (BUD-10) se leen igual: una imagen muestra un botón y, al pulsarlo, Quill busca el archivo por su huella en los servidores que nombra la dirección y después en las listas de sus autores. Los emojis personalizados (NIP-30) se dibujan dentro del texto a través del mismo servidor de imágenes que las fotos de perfil.
- **Guardar notas para luego** desde sus …, enteras en el dispositivo (Yo › «N guardadas»).
- **Menciones al escribir**: escribe @ y el principio de un nombre para elegir la cuenta (primero la gente que sigues).
- **Comentarios** (NIP-22, kind 1111): se ven en los hilos, en Menciones y en los números de tus notas, junto a las respuestas clásicas.
- **Artículos largos** (NIP-23) citados en las notas se abren como texto: título, autor, resumen, apartados, párrafos y listas, con los enlaces escritos enteros.
- **Borrar tus notas** desde sus … (pregunta antes y dice lo que borrar puede y no puede hacer).
- **Temas que te interesan** (Ajustes): las notas que hablan de ellos llevan la marca «Te interesa», con el tema; sin IA, sin reordenar ni ocultar nada, guardados en el dispositivo.
- **Buscar** (el botón de la lupa): al instante y en tu dispositivo, en las notas y nombres que Quill ya ha cargado (una sola #etiqueta pregunta además a tus relés por sus últimas notas); «Buscar en: La red», en Filtros, pregunta a dos relés de búsqueda NIP-50 solo cuando lo eliges, y muestra solo lo que encuentran.
- **Páginas de cuenta**: toca un nombre, un avatar o una @mención para ver el perfil de esa cuenta (como texto: sus imágenes nunca se cargan), cómo estás conectado con ella, **cuánto la respalda la red** (una puntuación sobre 100 con el motivo de cada punto, la misma que la de nostrclaw) y sus notas y respuestas; con un firmador conectado, **seguir / dejar de seguir** y **silenciar / dejar de silenciar** desde ahí (silenciar está también en los … de cada nota; tu lista de silenciados es pública, y Quill deja el resto, parte privada incluida, como está).
- **Reaccionar** con un toque; **compartir** (repostear) o **citar** una nota tras una confirmación; lo que ya has reaccionado o respondido queda marcado; **responder** y **escribir una nota** con una pantalla de revisión que muestra el texto exacto, el tipo, las etiquetas y los relés antes de pedirle nada al firmador.
- **Pantallas anchas**: en un ordenador (unos 1100 px o más) **Feeds, Menciones y Yo van una al lado de otra**, cada una con su propio desplazamiento, y un hilo, una cuenta, una lista o la Selección del día se abre en el sitio de Yo (nunca en una cuarta columna, que estrechaba las demás; × devuelve Yo). En el móvil sigue siendo una sola columna con las pestañas abajo.
- **Ayuda**: una página con secciones plegables (el filtro, escribir con Clave, ajustes, instalar), tras el botón ?, en los dos idiomas.
- **Avatares**: iniciales sobre un color, robots, figuras de píxeles o criaturas de Halloween (calabazas, fantasmas, murciélagos, calaveras, gatos, arañas, brujas), todos dibujados a partir de la clave de la cuenta (no se carga nada).
- **Ajustes**: tu propia lista de relés (con prueba de conexión; se puede publicar en Nostr como tu lista NIP-65, y se usa como punto de partida en un dispositivo nuevo) y cuatro tamaños de letra, ambos recordados en el dispositivo.
- Inglés y español; tema oscuro; pensado primero para móvil, y también cómodo en un ordenador.
- Instalable como app en iPhone y Android.

### Lo que no hace (a propósito, o todavía)

Ni mensajes directos ni listas, ni vídeo, y los artículos largos se leen pero no se escriben. La lista de relés la editas tú en ⚙ Ajustes (junto a los botones de idioma) (solo direcciones seguras `wss://`, de 1 a 10, seis relés públicos por defecto), pero es una lista única para todo, no se lee por autor (NIP-65). Sin notificaciones del sistema (necesitarían un service worker y avisos push); en su lugar, con la app abierta mira una vez por minuto y muestra un número en *Menciones* con lo nuevo desde tu última visita (respuestas, menciones y reacciones a tus notas; lo que el filtro ocultaría no cuenta, se lista aparte). Sin modo sin conexión: las notas llegan en vivo de los relés, así que una copia guardada solo mostraría una pantalla vacía.

## Escribir: Quill nunca ve tu clave privada

*Conectar Clave* te pide que pegues la **dirección `bunker://`** que te da Clave (o que pulses *Pegar y conectar* después de copiarla en Clave). Clave guarda la clave y firma; Quill solo guarda una clave de aplicación, en este navegador, que lo identifica ante Clave.

**Por qué `bunker://` y no un enlace:** Clave firma en segundo plano solo para clientes emparejados así (su servicio de avisos la despierta para las peticiones que llegan por `relay.powr.build`). Con un enlace o un QR `nostrconnect://`, probado en un iPhone, Clave solo contestaba con la app abierta en pantalla. El enlace sigue ofrecido como alternativa (*Usar un enlace en su lugar*).

**Sirve cualquier firmador NIP-46, también uno propio.** El campo acepta cualquier dirección `bunker://`, no solo la de Clave. Si prefieres no depender de que una app del móvil se despierte, puedes tener tu propio firmador en un servidor tuyo (el autor usa [hivescope-bunker](https://github.com/rzazo24/hivescope-bunker): la clave cifrada en disco, desbloqueada a mano tras cada reinicio, y una conexión distinta por aplicación que solo puede firmar los tipos de evento que esa aplicación necesita, con un límite por hora). El intercambio es real: la clave pasa a vivir (cifrada) en ese servidor y no en el llavero de tu móvil. Quill le pide a ese firmador lo mismo que a Clave, y su propia política de firma se aplica en los dos casos. Cada emparejamiento nuevo empieza con una clave de aplicación nueva, así que una conexión que borraste en el firmador se puede volver a emparejar.

- Quill manda **una** petición al firmador (una sola notificación) y espera hasta 90 segundos, con un botón Cancelar; no se publica nada si el firmador no firma. Un toque nuevo sustituye a una petición que siga esperando.
- Lo que vuelve se **verifica**: firma válida, tu clave, y exactamente el tipo, el contenido y las etiquetas que se pidieron (un firmador que añade una mención oculta es rechazado). Después publica en los relés y muestra el resultado **relé por relé**, con un reintento para los que fallaron que no necesita una firma nueva.
- La política propia de Quill solo firma notas (hasta 1000 caracteres), reacciones, reposts (de una nota de texto real y bien firmada, tras una confirmación), cambios de tu lista de seguidos (tu lista más reciente con exactamente una cuenta añadida o quitada, nunca construida sobre una copia vieja o parcial) y, cuando pulsas el botón en Ajustes, tu lista de relés (NIP-65, tipo 10002, exactamente con la forma que Quill construye) y tu lista de servidores de fotos (tipo 10063, solo direcciones de servidor), y, con las fotos activadas, el permiso para subir una foto (tipo 24242: un archivo por su huella, durante cinco minutos, nunca publicado), como mucho 20 firmas por hora (y, aparte, 40 reacciones por hora), **sea cual sea el nivel de confianza que le des en el firmador**. Nivel sugerido para Quill en Clave: *medio* (aprueba solo los tipos 1, 6 y 7, que es todo lo que Quill necesita); *completo* también aprobaría borrados, listas de seguidos y de relés, que Quill nunca pide.
- Un firmador de una cuenta distinta de la que estás leyendo se rechaza y se desconecta.

## Instálala como app

- **iPhone (Safari):** Compartir → Añadir a pantalla de inicio.
- **Android (Chrome):** menú → Instalar app.

Una vez instalada se abre a pantalla completa con su icono. **Guarda sus propios datos**, separados del navegador: tendrás que volver a entrar y a conectar tu firmador dentro de ella. No hay «tirar para recargar»: usa el botón **↻**, pulsa otra vez la pestaña actual, o vuelve pasados unos minutos (se actualiza sola a los dos).

**Las versiones nuevas se anuncian solas.** Cada compilación tiene un identificador, publicado en `/version.json`; la app lo compara con el suyo al arrancar, al volver a ella y cada diez minutos, y muestra una barra *Actualizar* cuando difieren (el botón solo recarga la página).

## Desarrollo

```bash
npm install
npm test            # pruebas unitarias y de integración (la del firmador contra un relé real se omite sin RELAY_BIN)
npm run build       # comprobación de tipos + compilación de producción
npm run dev
```

Comprobaciones en navegadores reales (Chromium de Playwright), sobre `npm run build`:

```bash
node test/e2e.mjs <npub>               # todo el flujo de lectura contra los relés reales
npm run e2e:sign                       # el apretón de manos de conexión con un Clave simulado (QUILL_URL=… prueba una copia desplegada)
npm run e2e:pwa                        # ¿es instalable?, ¿está bien el manifiesto?, ¿funciona el aviso de versión?
node test/e2e-shell.mjs <clave hex>    # la estructura: la página no se desplaza, solo el contenido; la barra de pestañas no se mueve
node test/e2e-align.mjs <clave hex>    # alineación en escritorio (ventana estrecha y las tres columnas) con barras de desplazamiento clásicas visibles
npm run probe -- <npub>                # la capa de datos contra los relés reales: qué haría el filtro
npm run screenshots                    # regenera docs/screenshot*.png con datos de demostración inventados (antes, npm run build)
```

Organización del código: `src/core` lógica pura (seguridad del texto, hilos, el filtro) · `src/data` carga de seguidos, grafo, silenciados y listas · `src/net` el único código que habla con los relés (descarta eventos con firma mala o que no responden a lo que se pidió) · `src/sign` el firmador NIP-46, la política de firma y el flujo firmar-y-publicar · `src/ui` la página (DOM construido con `textContent`, nunca con `innerHTML`). `CLAUDE.md` recoge las reglas de diseño que no deben erosionarse y lo aprendido sobre iOS, Android y Clave.

### Despliegue

`scripts/deploy.sh <repo-del-relé> <dominio>` compila, copia `dist/` junto a un bloque de sitio de [Caddy](https://caddyserver.com) (`deploy/quill.caddy.template`, con cabeceras de seguridad estrictas), **valida toda la configuración de Caddy** y solo entonces la recarga; si la validación falla, restaura los archivos anteriores.

Opcional: `server/avatars` (Go, sin dependencias nativas) sirve las fotos de perfil como miniaturas cuadradas en `/avatar?u=<foto>&s=96`: el servidor las descarga una vez y las guarda, así que quien lee se baja unos kilobytes en vez de megas, y los sitios de las fotos ven al servidor, no a quien lee. Solo pide direcciones `https` públicas (comprobadas al conectar), como mucho 8 MB, solo imágenes, con un límite de peticiones por cliente. Se compila con `go build` en esa carpeta y se ejecuta como servicio escuchando donde solo Caddy llegue (el bloque del sitio le pasa `/avatar`). Sin él, las fotos vienen directamente de sus sitios.

## Estado de la técnica

Mirado antes de empezar (octubre de 2026): Coracle oculta notas bajo un umbral de red de confianza sin decir por qué; nostui es un cliente de terminal sin filtro de spam.

## Licencia

[MIT](LICENSE) © 2026 rzazo24. Libre para usar, copiar, modificar y distribuir, sin garantía. El texto legal que vale es el original en inglés del archivo `LICENSE`; esto es solo un resumen.
