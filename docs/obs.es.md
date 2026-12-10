# Usar HypeDesk en OBS

[English](obs.md)

HypeDesk le da a OBS un **dock** (el panel dentro de OBS), un **overlay de chat** y **cualquier widget por separado** (fuentes Browser Source para tu escena). Todas las sirve el core de HypeDesk, así que **el core tiene que estar corriendo** (abrí la app de HypeDesk) para que OBS las cargue. Si OBS arranca primero, hacé clic derecho en la fuente o el dock y elegí **Refresh** cuando HypeDesk esté abierto.

Podés copiar las URLs del dock y del overlay desde **Configuración → OBS → Fuentes de navegador** en HypeDesk, y la de un widget desde sus ajustes (ver abajo).

| Página          | URL                                   | En OBS              |
| --------------- | ------------------------------------- | ------------------- |
| Dock            | `http://127.0.0.1:4848/?view=dock`    | Custom Browser Dock |
| Overlay de chat | `http://127.0.0.1:4848/overlay/chat`  | Browser Source      |
| Overlay de alertas | `http://127.0.0.1:4848/overlay/alerts` | Browser Source   |
| Un widget       | `http://127.0.0.1:4848/?widget=<id>&transparent=1` | Browser Source |

Los nombres de los menús de OBS quedan en inglés; si usás OBS en español, buscá las mismas opciones en el mismo lugar.

## Agregar el dock

1. Docks → **Custom Browser Docks**.
2. Dock Name `HypeDesk`, URL `http://127.0.0.1:4848/?view=dock` → **Apply**.
3. Arrastrá el dock a donde quieras. Necesita unos **400 × 600** para estar cómodo; más ancho deja más lugar a los widgets.

## Agregar el overlay de chat

1. En tu escena, **+** → **Browser** → nombre `HypeDesk chat`.
2. URL `http://127.0.0.1:4848/overlay/chat?lang=es`.
3. Tamaño recomendado: **400 × 600** para una columna al costado, o **1080 × 1920** en un lienzo vertical (9:16). Los mensajes se apilan desde abajo.
4. Dejá el fondo transparente. El Custom CSS que OBS trae por defecto (`body { background-color: rgba(0, 0, 0, 0); ... }`) sirve.

Opciones en la URL:

- `?platforms=twitch,kick`: mostrar solo algunas plataformas (`twitch`, `kick`, `youtube`, `tiktok`).
- `?lang=es`: textos en español.
- `?canvas=v`: la fuente está en un lienzo vertical (9:16), por ejemplo Aitum Vertical. Los mensajes dejan libres los botones de la plataforma a la derecha y abajo.
- Combinalas con `&`: `/overlay/chat?platforms=tiktok&lang=es`.

El overlay usa el tema activo en HypeDesk y se recarga solo cuando lo cambiás.

## Agregar el overlay de alertas

El overlay de alertas muestra las alertas en pantalla (follows, subs, regalos, bits, raids, regalos de TikTok, hitos de me gusta, Super Chats, donaciones…) de a una, como texto. Lo maneja el widget **Cola de alertas**: pausar, saltar, repetir, vaciar y **Ajustes de alertas** (qué alertas manda cada plataforma, el regalo mínimo de TikTok en diamantes, el hito de me gusta, cuánto dura una alerta en pantalla y la ventana para agrupar regalos masivos).

1. En tu escena, **+** → **Browser** → nombre `HypeDesk alertas`, URL `http://127.0.0.1:4848/overlay/alerts?lang=es`. Tamaño: **1920 × 1080** (centra la alerta).
2. En un lienzo de Aitum Vertical (9:16) agregá una segunda fuente con `http://127.0.0.1:4848/overlay/alerts?lang=es&canvas=v`, **1080 × 1920**. Deja la alerta lejos de la barra de arriba, los botones del costado, los comentarios y la barra de regalos de TikTok.

Las dos fuentes muestran la misma alerta al mismo tiempo. Opciones: `platforms=tiktok` (solo las alertas de esas plataformas), `lang=es`, `canvas=v`. Selectores para Custom CSS: `#alert`, `#alert > .card` (con `data-platform` y `data-type`), `.title`, `.message`.

### Medios de un pack de recursos

Para mostrar un stream pack que tengas (WebM con alfa, imágenes, sonidos, fuentes) en vez de texto, poné el pack en su propia carpeta en `%APPDATA%\HypeDesk\assets\<pack>\` (`~/.hypedesk/assets/<pack>/` en macOS y Linux) con un `pack.json` ([schema](../schemas/pack.schema.json), ejemplo en [`packs/example`](../packs/example/pack.json)). Después, en **Ajustes de alertas** → **Pack de recursos**, elegilo, tocá **Usar pack** y tocá **16:9** o **9:16** al lado de una plantilla para mandar una alerta de prueba a ese lienzo. Las alertas sin plantilla siguen como texto. Nunca subas al repo un pack comprado. Selectores: `#alert > .pack` (con `data-type`), `.lines`, `.line`.

## Agregar un solo widget

Cualquier widget del panel puede ser una Browser Source por separado, con sus ajustes y el tema activo.

1. En HypeDesk, **Editar diseño** → el **⚙** (ajustes) del widget.
2. En **En OBS**, hacé clic en **Copiar URL para OBS** (o **Copiar URL para un lienzo vertical** para Aitum Vertical).
3. En tu escena, **+** → **Browser** → pegá la URL. Elegí el tamaño que quieras; el widget lo ocupa entero.

La URL se ve así: `http://127.0.0.1:4848/?widget=chat-1&transparent=1`. Opciones:

- `transparent=1`: sin fondo detrás del widget (sacalo para usar el fondo del tema).
- `canvas=v`: lienzo vertical (9:16); el widget deja libres los bordes derecho e inferior. Agregá el mismo widget dos veces, una por lienzo, para mostrarlo en los dos.
- `lang=es`: textos en español (los botones de copiar lo agregan si HypeDesk está en español).

Cambiá los ajustes del widget en HypeDesk, no en OBS: la fuente muestra esos ajustes y el tema en vivo, pero nunca guarda nada. Si sacás el widget de todos los diseños, su URL deja de funcionar y la fuente lo avisa.

## Consejos de Custom CSS

El cuadro **Custom CSS** de la Browser Source se aplica encima del overlay. Selectores útiles:

| Selector       | Qué es                            |
| -------------- | --------------------------------- |
| `#chat`        | La lista de mensajes (alto total) |
| `#chat > li`   | Un mensaje                        |
| `.name`        | El nombre de quien escribe        |
| `.emote`       | La imagen de un emote             |

Ejemplos:

```css
/* Texto más grande */
#chat { font-size: 24px; }
/* Sin recuadros, solo texto con sombra */
#chat > li { background: none; border-left: none; text-shadow: 0 1px 3px #000; }
/* Los mensajes nuevos arriba */
#chat { flex-direction: column-reverse; justify-content: flex-end; }
```

## Límites actuales

Para ser claros con lo que todavía no está:

- `canvas=v` solo agrega márgenes de zona segura: todavía no hay un layout distinto por lienzo.
- Todavía **no hay overlays de alertas ni de metas**. Solo chat.
