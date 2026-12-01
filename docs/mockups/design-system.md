# HypeDesk — Design System ("Neutral" default theme)

Open source desktop control room for multistreamers (Twitch, Kick, TikTok, YouTube). Inspired by OBS Studio: sober, neutral, professional, dense. Cool grays, single muted blue accent. No gradients, no shadows-as-decoration, no illustrations.

## Color tokens
| Token | Value |
|---|---|
| bg.app | #1B1C20 |
| bg.panel | #24262B |
| bg.panelHeader | #2C2F35 |
| bg.hover | #31343B |
| border.default | #373A41 |
| text.primary | #E4E5E7 |
| text.secondary | #9DA1A9 |
| accent | #3B82F6 (active states, focus, primary button only) |
| danger | #E5484D |
| warning | #F5A524 |
| success | #3DD68C |

## Platform colors (accents only)
Twitch #9146FF, Kick #53FC18, TikTok #FE2C55, YouTube #FF0000.
Used only as thin 2-3px left bar on chat messages/feed rows + small icon/label. Never rely on color alone: platform icon or label always shown.

## Typography
- UI: Inter, 12-13px base, 11px labels, 600 weight panel titles (uppercase optional, letter-spacing small).
- Numbers, timestamps, viewer counts, uptime: JetBrains Mono.

## Shape & density
- Radius: 4px panels, 3px controls.
- 1px borders #373A41. Dense spacing (4/6/8px). Compact rows (~24-28px).
- Panels: header bar (#2C2F35, ~28px tall, title + small icon actions) over body (#24262B).

## Layout model
- 12-column widget grid, each widget a panel. Breakpoints: desktop, narrow OBS dock (~350-400px, single column stacked/tabs), mobile.
- Edit mode shows drag/resize handles; "Edit layout" button in top bar. Named layouts ("Gaming", "Just Chatting", "Mod").
- Bottom status bar like OBS (connection dots, CPU, dropped frames, mono numbers).

## Icons
Simple line icons (Lucide style), 14-16px, text.secondary color.
