# Usar HypeDesk en OBS

[English](obs.md)

HypeDesk le da a OBS dos páginas: un **dock** (el panel dentro de OBS) y un **overlay de chat** (una fuente Browser Source para tu escena). Las dos las sirve el core de HypeDesk, así que **el core tiene que estar corriendo** (abrí la app de HypeDesk) para que OBS las cargue. Si OBS arranca primero, hacé clic derecho en la fuente o el dock y elegí **Refresh** cuando HypeDesk esté abierto.

Podés copiar las dos URLs desde **Configuración → OBS → Fuentes de navegador** en HypeDesk.

| Página          | URL                                   | En OBS              |
| --------------- | ------------------------------------- | ------------------- |
| Dock            | `http://127.0.0.1:4848/?view=dock`    | Custom Browser Dock |
| Overlay de chat | `http://127.0.0.1:4848/overlay/chat`  | Browser Source      |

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
- Combinalas con `&`: `/overlay/chat?platforms=tiktok&lang=es`.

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

- El overlay de chat usa un **tema fijo**. El tema del panel no se le aplica; por ahora usá Custom CSS.
- Todavía **no hay URLs por widget**: no podés poner un solo widget del panel en OBS (lo sigue #262).
- Todavía **no hay overlays de alertas ni de metas**. Solo chat.
