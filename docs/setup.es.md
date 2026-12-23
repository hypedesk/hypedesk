# Configurar HypeDesk desde cero

[English](setup.md)

Esta guía lleva una PC con Windows sin nada instalado hasta un HypeDesk funcionando: chat y eventos de Twitch, Kick, YouTube y TikTok en un solo panel. Hacé solo las partes de las plataformas en las que transmitís.

| Transmitís en                     | Necesitás                                      |
| --------------------------------- | ---------------------------------------------- |
| Twitch, Kick, YouTube, donaciones | [Streamer.bot](#1-streamerbot)                 |
| TikTok                            | [TikFinity Desktop](#2-tikfinity-desktop)      |
| Cualquiera, en OBS                | [OBS Studio](#4-dock-y-overlay-de-obs) (opcional) |

Todo corre en la misma PC que HypeDesk. Los nombres de los menús quedan en inglés, como aparecen en Streamer.bot 1.x y TikFinity Desktop al momento de escribir esto; si alguno cambió de lugar, buscá las mismas palabras cerca.

## 1. Streamer.bot

Streamer.bot se conecta a Twitch, Kick y YouTube y le pasa a HypeDesk el chat y los eventos.

### Instalar

1. Descargá Streamer.bot de [streamer.bot/download](https://streamer.bot/download). Es un `.zip`, no un instalador.
2. Descomprimilo en una carpeta tuya, por ejemplo `C:\Tools\Streamer.bot`. Evitá `Program Files` (necesita escribir en su propia carpeta) y las carpetas sincronizadas con OneDrive o el Escritorio.
3. Ejecutá `Streamer.bot.exe`. Si Windows pide el runtime de .NET, aceptá e instalalo.

### Conectar tus cuentas

En la pestaña **Platforms**, para cada plataforma en la que transmitís:

- **Twitch:** Platforms → Twitch → Accounts → **Connect** al lado de *Broadcaster*, e iniciá sesión con la cuenta de tu canal en la ventana del navegador que se abre. La cuenta *Bot* es opcional.
- **Kick:** Platforms → Kick → Accounts → **Connect** al lado de *Broadcaster*.
- **YouTube:** Platforms → YouTube → Accounts → **Connect** al lado de *Broadcaster*. El chat de YouTube solo existe mientras tenés una transmisión en vivo (o programada).

Cada cuenta aparece como conectada (con tu nombre y avatar) cuando funcionó.

**Donaciones (opcional):** en **Integrations**, conectá StreamElements, Streamlabs, Ko-fi o el que uses. Sus donaciones aparecen también en HypeDesk.

### Activar el servidor WebSocket

HypeDesk habla con Streamer.bot a través de su servidor WebSocket local.

1. Andá a **Servers/Clients → WebSocket Server**.
2. Dejá **Address** en `127.0.0.1` y **Port** en `8080`.
3. Marcá **Auto Start**, así arranca cada vez que abrís Streamer.bot.
4. Marcá **Authentication** y poné una **contraseña** (password). Sin ella HypeDesk puede leer el chat pero no deja enviar mensajes. Anotala: HypeDesk te la va a pedir.
5. Hacé clic en **Start Server**. El estado pasa a *Started* / *Listening*.

Dejá Streamer.bot abierto mientras transmitís. Para que arranque con Windows, poné un acceso directo a `Streamer.bot.exe` en `shell:startup` (Win+R → `shell:startup`).

## 2. TikFinity Desktop

HypeDesk lee los LIVE de TikTok a través de TikFinity Desktop. Es solo lectura: TikTok no tiene API de moderación y TikFinity no puede enviar chat.

1. Descargá **TikFinity Desktop** de [tikfinity.zerody.one](https://tikfinity.zerody.one) e instalalo.
2. Abrilo e **iniciá sesión con tu cuenta de TikTok** (la misma con la que salís en vivo). TikFinity solo se puede conectar a tu propio LIVE.
3. No hay nada más que configurar: mientras TikFinity Desktop está abierto, publica los eventos en `127.0.0.1:21213`, y HypeDesk lo encuentra ahí.

Los eventos (chat, regalos, likes, follows, compartidos, espectadores) solo llegan mientras estás en LIVE en TikTok. Antes de eso, HypeDesk muestra TikFinity como encontrado pero sin actividad.

## 3. HypeDesk

1. Conseguí HypeDesk (ver [Quick start](../README.md#quick-start)) e iniciá **HypeDesk** desde el menú Inicio. Todavía no está firmado: si SmartScreen dice "Windows protegió tu PC", hacé clic en **Más información → Ejecutar de todas formas**.
2. HypeDesk abre su asistente de configuración. En el primer paso, elegí tu **idioma** (Español).
3. **Plataformas:** marcá las plataformas en las que transmitís.
4. **Fuentes:** HypeDesk busca en esta PC.
   - **Streamer.bot · Encontrado · requiere contraseña:** escribí la contraseña del WebSocket del paso 1 y hacé clic en **Guardar contraseña**. Se guarda en el Administrador de credenciales de Windows, nunca en un archivo.
   - **HypeDesk Bridge:** hacé clic en **Copiar cadena de importación**. En Streamer.bot, hacé clic en **Import** en la barra de arriba, pegalo y hacé clic en **Import**. De vuelta en HypeDesk, hacé clic en **Verificar de nuevo**. Esto activa responder, borrar, silenciar y banear en Twitch y Kick. Repetilo después de cada actualización de HypeDesk.
   - **TikFinity Desktop · Encontrado:** no hay que hacer nada.
   - **No encontrado:** la app no está abierta o su servidor está apagado. Arreglalo con los pasos de arriba y hacé clic en **Buscar de nuevo**.
5. Elegí un layout inicial, los widgets, su distribución y un tema, y después **Abrir mi panel**.

Todo esto se puede cambiar después en **Conexiones → Fuentes** (en la barra lateral izquierda), o repitiendo el asistente desde **Configuración → General → Configuración inicial** (Configuración está abajo en la barra).

## 4. Dock y overlay de OBS

Opcional, con [OBS Studio](https://obsproject.com):

- **Dock:** Docks → Custom Browser Docks → nombre `HypeDesk`, URL `http://127.0.0.1:4848/?view=dock` → Apply.
- **Overlay de chat:** agregá una fuente Browser Source con la URL `http://127.0.0.1:4848/overlay/chat?lang=es`. Agregá `&platforms=twitch,kick` para mostrar solo algunas plataformas.

Tamaños, Custom CSS y límites actuales: **[Usar HypeDesk en OBS](obs.es.md)**.

## Antes de salir en vivo

- [ ] Streamer.bot abierto, cuentas conectadas, servidor WebSocket *Started*.
- [ ] TikFinity Desktop abierto y con sesión iniciada (si transmitís en TikTok).
- [ ] HypeDesk muestra cada fuente como conectada en la barra de estado.
- [ ] Mandá un mensaje de prueba desde HypeDesk y fijate que aparezca en el chat de tu canal.

## Problemas comunes

| Problema | Solución |
| -------- | -------- |
| Streamer.bot "No encontrado" | Streamer.bot no está abierto o el servidor WebSocket no arrancó. Revisá Servers/Clients → WebSocket Server, puerto `8080`. |
| Sigue pidiendo contraseña después de guardarla | No coincide con la de Streamer.bot. Copiala de nuevo de Servers/Clients → WebSocket Server → Authentication. |
| Llega el chat pero no puedo responder, borrar ni banear | Falta importar la acción HypeDesk Bridge (o es de una versión vieja de HypeDesk). Importala de nuevo desde Conexiones → Paquete de acciones de Streamer.bot. |
| No hay chat de YouTube | El chat de YouTube solo existe durante una transmisión en vivo o programada de la cuenta conectada. |
| TikFinity encontrado pero sin eventos | Todavía no estás en LIVE, o TikFinity tiene iniciada sesión con otra cuenta distinta a la que transmite. |
