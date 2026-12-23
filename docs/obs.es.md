# Usar HypeDesk en OBS

[English](obs.md)

HypeDesk le da a OBS un **dock** (el panel dentro de OBS), **overlay widgets** (chat, alertas, barra de info, metas) y **cualquier widget del panel por separado** (fuentes Browser Source para tu escena). Todas las sirve el core de HypeDesk, así que **el core tiene que estar corriendo** (abrí la app de HypeDesk) para que OBS las cargue. Si OBS arranca primero, hacé clic derecho en la fuente o el dock y elegí **Refresh** cuando HypeDesk esté abierto.

Podés copiar las URLs del dock y del overlay desde **Conexiones → OBS** (Fuentes de navegador) en HypeDesk, y la de un widget desde sus ajustes (ver abajo).

| Página          | URL                                   | En OBS              |
| --------------- | ------------------------------------- | ------------------- |
| Dock            | `http://127.0.0.1:4848/?view=dock`    | Custom Browser Dock |
| Overlay widget  | `http://127.0.0.1:4849/w/<instancia>/` | Browser Source     |
| Un widget       | `http://127.0.0.1:4848/?widget=<id>&transparent=1` | Browser Source |

Los nombres de los menús de OBS quedan en inglés; si usás OBS en español, buscá las mismas opciones en el mismo lugar.

## Agregar el dock

1. Docks → **Custom Browser Docks**.
2. Dock Name `HypeDesk`, URL `http://127.0.0.1:4848/?view=dock` → **Apply**.
3. Arrastrá el dock a donde quieras. Necesita unos **400 × 600** para estar cómodo; más ancho deja más lugar a los widgets.

## Overlay widgets: chat, alertas, barra de info, metas

Todo lo que HypeDesk pone en el stream es un **overlay widget**, servido desde su propio origen, `http://127.0.0.1:4849`. HypeDesk trae cuatro oficiales: **Chat**, **Caja de alertas**, **Barra de info** y **Metas**. Cada uno se puede agregar varias veces como **instancias**: cada instancia tiene su nombre, sus ajustes y su URL, por ejemplo "Alertas – horizontal" y "Alertas – vertical".

1. En HypeDesk, **Alertas y overlays** → **Widgets de overlay**. Junto al widget, escribí un nombre y tocá **Agregar**. **Editar** abre su editor, donde cambiás sus ajustes.
2. **Copiar URL de <nombre>**. Es como `http://127.0.0.1:4849/w/<instancia>/`. Agregá `?lang=es` para los textos en español.
3. En tu escena, **+** → **Browser** → pegá la URL. Dejá que la fuente cubra todo el lienzo y ubicá el widget en HypeDesk: **Editar** abre su editor, donde la caja de **Posición** (la caja de alertas, la columna del chat, la barra, las metas) se arrastra y se redimensiona sobre una vista previa. Las instancias creadas antes del editor ocupan toda la fuente, así que las fuentes que ajustaste en OBS se ven igual. Para un lienzo vertical (Aitum Vertical), agregá otra instancia con medios hechos para 9:16 y ponela en la escena vertical.

Todas las instancias muestran la misma alerta al mismo tiempo, y los cambios de ajustes se ven en vivo. Las URLs viejas `/overlay/chat` y `/overlay/alerts` ahora llevan a OBS a tu primera instancia de Chat o Caja de alertas, o explican cómo pasarte.

### Alert Box con un pack comprado

1. Copiá el pack (WebM con alfa, MP3, fuentes) a tu **biblioteca de medios**, `%APPDATA%\HypeDesk\media\` (`~/.hypedesk/media/` en macOS y Linux), por ejemplo `media\Holographics\Follow.webm`. Nunca subas al repo un pack comprado.
2. Agregá una instancia de Caja de alertas. Sus ajustes tienen un grupo **General** (fuente, tamaño, colores, el tiempo máximo que una alerta retiene la cola) y 18 variaciones de alerta, cada una con el nombre de lo que la dispara.
3. Una variación aplica a un **evento**, una **plataforma** opcional y un rango de **monto** (bits, diamantes de TikTok, espectadores, meses…; máximo 0 es sin límite). Gana la primera variación activa que coincide, así que poné las específicas (regalo de TikTok 1000+) antes que las generales. Por defecto, los regalos de TikTok vienen en tres niveles: 1–99, 100–999 y 1000+ diamantes.
4. Por variación elegí un **video** (WebM con alfa; se reproduce hasta el final salvo que pongas una duración) o una **imagen**, un **sonido**, el **volumen** (video y sonido), dos **líneas de texto** con `{user}`, `{amount}`, `{giftName}`, `{message}`, `{recipient}` y `{reward}` (primera línea vacía: el texto por defecto en el idioma de la URL), una **fuente** (un nombre de familia o un archivo de fuente de la biblioteca), tamaño, posición del texto y las animaciones de entrada y salida.
5. En **Probar alertas**, tocá **Probar <tipo> (<plataforma>)** para lanzar una alerta de prueba por la cola.

Selectores para Custom CSS: `#alert > .alert` (con `data-variation`, `data-type`, `data-platform`), `.media`, `.text`, `.line`, `.token-user` (y los demás placeholders).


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

El cuadro **Custom CSS** de la Browser Source se aplica encima del overlay. Selectores útiles en el widget Chat:

| Selector     | Qué es                                   |
| ------------ | ---------------------------------------- |
| `#chat`      | La lista de mensajes (su caja de Layout) |
| `#chat > li` | Un mensaje                               |
| `.name`      | El nombre de quien escribe               |
| `.emote`     | La imagen de un emote                    |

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

- `canvas=v` solo agrega márgenes de zona segura a los widgets del panel por separado.
