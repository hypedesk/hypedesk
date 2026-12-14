# Building a theme

A HypeDesk theme is a **JSON file of design tokens**: colors, fonts, radii, density and the OBS overlay styles. Themes are data only. They are validated against [`schemas/theme.schema.json`](../schemas/theme.schema.json), stored by the core, and applied as CSS variables. They never run code.

HypeDesk ships three official themes, defined in [`packages/theme-kit/src`](../packages/theme-kit/src):

| Theme | File | `mode` | Notes |
|---|---|---|---|
| *Neutral* (default) | `neutral.ts` | `dark` | OBS-inspired: cool grays, one muted blue accent ([BRIEF §6](BRIEF.md#6-visual-identity-and-theme-system)). |
| *Neutral Light* | `neutral-light.ts` | `light` | Same identity on light grays. |
| *High Contrast* | `high-contrast.ts` | `dark` | Black backgrounds, white text, bright accents. |

The quickest way to start is to export one of them and edit it.

## The file

```json
{
  "$schema": "https://raw.githubusercontent.com/hypedesk/hypedesk/main/schemas/theme.schema.json",
  "name": "My theme",
  "author": "your name",
  "mode": "dark",
  "tokens": {
    "bg": { "app": "#1B1C20", "panel": "#24262B" },
    "accent": "#60A5FA",
    "font": { "ui": "Inter", "mono": "JetBrains Mono", "scale": 1 },
    "radius": { "panel": 4 },
    "density": "compact"
  }
}
```

- `name` (required): shown on the theme card. Importing a theme with the same name again replaces the installed one.
- `author`, `$schema` (optional). With `$schema` set, editors such as VS Code autocomplete and check the tokens as you type.
- `mode` (required): `"dark"` or `"light"`. See [Light and dark](#light-and-dark).
- `tokens` (required): every token is optional. **Anything you leave out falls back to Neutral**, so a theme can be as small as one accent color.
- `customCss` (optional): reserved by the schema. The app does not apply it yet.

Unknown keys are rejected, so a typo like `accnet` is reported instead of silently ignored.

## Tokens

Colors are hex: `#RRGGBB`, or `#RRGGBBAA` with alpha. Sizes are numbers in pixels. Each token becomes a CSS variable (`toCssVariables` in [`css.ts`](../packages/theme-kit/src/css.ts)); widgets use only those variables, never hardcoded colors ([CONTRIBUTING](../CONTRIBUTING.md#no-hardcoded-colors-in-widgets)).

### Dashboard

| Token | CSS variable | What it affects | Neutral |
|---|---|---|---|
| `bg.app` | `--color-bg-app` | Window background, the gaps between panels. | `#1B1C20` |
| `bg.panel` | `--color-bg-panel` | Panel bodies, dialogs, menus. | `#24262B` |
| `bg.panelHeader` | `--color-bg-panel-header` | Panel tab strips and headers, the status bar, inputs. | `#2C2F35` |
| `bg.hover` | `--color-bg-hover` | Hovered rows, buttons and tabs. | `#31343B` |
| `border.default` | `--color-border-default` | Panel, input and button borders, separators. | `#373A41` |
| `text.primary` | `--color-text-primary` | Body text: chat messages, labels, values. | `#E4E5E7` |
| `text.secondary` | `--color-text-secondary` | Muted text: timestamps, hints, captions. | `#9DA1A9` |
| `accent` | `--color-accent` | Active and selected states, primary buttons, **focus outlines**, drag targets. Also link and badge text, so it must read at 4.5:1 on every `bg`. | `#60A5FA` |
| `danger` | `--color-danger` | Errors, destructive actions, the LIVE dot. Also error and alert text, so it must read at 4.5:1 on every `bg` (as must `warning` and `success`). | `#F87171` |
| `warning` | `--color-warning` | Connecting/reconnecting states, missing items. | `#F5A524` |
| `success` | `--color-success` | Connected states, confirmations. | `#3DD68C` |
| `platform.twitch` / `.kick` / `.tiktok` / `.youtube` | `--color-platform-*` | The thin bar beside a message and the platform icon. Accents only: the icon is always shown, so color is never the only cue. | `#9146FF` / `#53FC18` / `#FE2C55` / `#FF0000` |
| `font.ui` | `--font-ui` | The UI font family. System sans-serif is the fallback. | `Inter` |
| `font.mono` | `--font-mono` | Timestamps, counters, numbers. System monospace is the fallback. | `JetBrains Mono` |
| `font.scale` | `--hd-font-scale` | Reserved for scaling the UI text size. Not applied yet. | `1` |
| `radius.panel` | `--radius-panel` | Panel and card corners. | `4` |
| `radius.control` | `--radius-control` | Button, input and chip corners. | `3` |
| `density` | `--spacing` | `compact` (0.25 rem spacing unit) or `comfortable` (0.3125 rem). Paddings and gaps are multiples of it. | `compact` |

One variable is **derived**, not set: `--color-on-accent`, the text color on accent fills (primary buttons, the current onboarding step). It is whichever of `text.primary` and `bg.app` contrasts more with `accent`, so it works in both modes without a token.

### OBS overlays

Overlays (browser sources in OBS) have their own tokens in `tokens.overlay`, so a theme can style the stream differently from the dashboard.

| Token | CSS variable | What it affects | Neutral |
|---|---|---|---|
| `overlay.bg` | `--color-overlay-bg` | The page background. Keep it fully transparent (`#00000000`) so the stream shows through. | `#00000000` |
| `overlay.messageBg` | `--color-overlay-message-bg` | The box behind each chat message. Use alpha for a see-through box. | `#1B1C20CC` |
| `overlay.text` | `--color-overlay-text` | Message text. | `#E4E5E7` |
| `overlay.font` | `--font-overlay` | The overlay font family. | `Inter` |
| `overlay.fontSize` | `--text-overlay` | Message text size in pixels. | `20` |
| `overlay.radius` | `--radius-overlay` | Message box corners. | `4` |

Overlays also use the `platform.*` colors. The chat overlay currently renders with Neutral's overlay tokens; it will follow the active theme once the core passes it through.

## Light and dark

`mode` tells HypeDesk which family the theme belongs to. It does not invert anything: you set every color yourself. For a light theme, flip the roles:

- `bg.*` go light. Keep the same order of steps as Neutral (`app` → `panel` → `panelHeader` → `hover`), so panels still separate from the background and hover stays visible.
- `text.*` go dark.
- `accent` and the status colors usually need to be **darker** than their dark-mode versions to stay readable on white. Compare Neutral's `#60A5FA` accent with Neutral Light's `#1D4ED8`.
- The overlay is independent of `mode`: a light message box (`#FFFFFFE6`) with dark text works as well as a dark one.

## Density and fonts

- `compact` is OBS-like and dense; `comfortable` adds about 25 % more room around everything. Only the spacing unit changes, so layouts stay the same.
- Fonts must be installed on the computer that runs HypeDesk (and OBS, for overlays). If the font is missing, the system sans-serif or monospace font is used. Font names cannot contain quotes, `\`, `;`, `{`, `}`, `<` or `>`.

## Step by step

1. **Export.** Open Settings (bottom of the left rail) → *Appearance*, select *Neutral* (or another official theme), and click *Export current theme*. You get `theme-neutral.json`.
2. **Edit.** Change `name` first, so your import does not replace anything you care about. Then edit the tokens you want and delete the ones you don't: they fall back to Neutral.
3. **Import with preview.** In *Appearance*, drop the `.json` on the import area, click *Paste* to read it from the clipboard, or use *From URL* (`https://` only, up to 256 KB). A valid theme is **previewed live** on the whole app before anything is saved.
4. **Apply or discard.** *Apply* installs the theme and makes it active. *Discard* returns to the active theme. Re-import the file after each edit; same `name` updates the installed copy.
5. **Share.** Community themes are welcome as pull requests. They will live in a top-level `themes/` folder under MIT ([BRIEF §6](BRIEF.md#themes)).

## Validation errors

Invalid input is never applied. The import area shows what went wrong:

- *This is not valid JSON.* — a syntax error: a trailing comma, a missing quote, a comment.
- *The theme is larger than 256 KB.*
- *This theme is not valid:* followed by one line per problem, in the form `path: message`. The path is where the problem is inside the file:

```text
tokens.bg.app: expected a hex color like #1B1C20, got "red"
mode: Invalid option: expected one of "dark"|"light"
tokens: Unrecognized key: "accnet"
tokens.overlay.fontSize: Too small: expected number to be >0
name: Invalid input: expected string, received undefined
```

Read `tokens.bg.app` as `"tokens" → "bg" → "app"`. *expected …, received undefined* means a required key is missing (here `name`). `(root)` means the file as a whole is wrong, for example an array instead of an object. The same check runs in code: `validateTheme(input)` from `@hypedesk/theme-kit` returns `{ ok: true, theme }` or `{ ok: false, errors }` with these strings.

## Accessibility

The official themes are tested against these WCAG 2.x contrast targets ([`contrast.test.ts`](../packages/theme-kit/test/contrast.test.ts)), measured against all four `bg.*` colors:

| Pair | Neutral Light, High Contrast | Neutral |
|---|---|---|
| `text.primary` | ≥ 7:1 (AAA) | ≥ 4.5:1 (AA) |
| `text.secondary` | ≥ 4.5:1 (AA) | ≥ 4.5:1 (AA) |
| `accent`, `danger`, `warning`, `success` | ≥ 4.5:1 (AA) | ≥ 4.5:1 (AA) |
| `--color-on-accent` on `accent` | ≥ 4.5:1 (AA) | ≥ 4.5:1 (AA) |
| `overlay.text` on `overlay.messageBg`, over black and over white | same as `text.primary` | ≥ 4.5:1 (AA) |

The overlay check flattens the message box over both a black and a white frame, because on stream it sits on top of whatever the camera or game shows. A see-through box needs enough alpha to keep the text readable on both.

The accent is also the focus outline color, so an accent that passes on every background keeps keyboard focus visible. The platform colors are brand colors and are not tested: the platform icon always goes with them.

### Checking your theme

Use any WCAG contrast checker with two hex colors, or theme-kit's `contrastRatio`:

```ts
import { contrastRatio } from "@hypedesk/theme-kit";

contrastRatio("#555A63", "#E2E5E9"); // 5.49 — text.secondary on bg.hover in Neutral Light
```

Check at least `text.primary` and `text.secondary` on each `bg.*`, and `accent` on `bg.app` and `bg.panel`. For a theme meant as accessible, aim for the targets above.
