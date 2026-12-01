# Mockups

Visual reference for HypeDesk's UI, made on 2026-12-01 from [BRIEF.md](../BRIEF.md) §5 (widgets and layouts) and §6 (visual identity).

**These are reference, not spec.** HypeDesk is fully customizable: users and the community own the layouts. The mockups define the *visual language* (tokens, density, how a widget looks inside) and the default "Gaming" preset. Where a mockup disagrees with BRIEF.md, BRIEF.md wins.

There are two sets. **Use the Claude Design set first**: its screens share one shell, stepper and component style. The Superdesign set came first, and it is still useful where Claude Design has no screen (OBS dock) or as an alternative.

## Primary: Claude Design (`claude-design/`)

Each screen is a `.png` plus its `.dc.html` source. `canvas.json` is the board index.

| Screen | Files | Related issues |
|---|---|---|
| Dashboard, "Gaming" preset | [png](claude-design/Main.png) · [src](claude-design/Main.dc.html) | #38 #42 #43 #44 #45 #46 #47 #48 #59 #64 |
| Edit mode + Add widget panel (12-col guides) | [png](claude-design/EditMode.png) · [src](claude-design/EditMode.dc.html) | #38 #39 |
| Layouts: mine + community | [png](claude-design/Layouts.png) · [src](claude-design/Layouts.dc.html) | #40 #85 |
| Import layout: validation + preview | [png](claude-design/ImportLayout.png) · [src](claude-design/ImportLayout.dc.html) | #40 #85 |
| Welcome tour step 3 — Sources | [png](claude-design/OnboardingSources.png) · [src](claude-design/OnboardingSources.dc.html) | #49 #27 #53 |
| Welcome tour step 4 — Starting point | [png](claude-design/OnboardingStart.png) · [src](claude-design/OnboardingStart.dc.html) | #49 #40 |
| Welcome tour step 5 — Widgets | [png](claude-design/Onboarding.png) · [src](claude-design/Onboarding.dc.html) | #49 |
| Themes: import + customize | [png](claude-design/Themes.png) · [src](claude-design/Themes.dc.html) | #35 #41 |

Sample data (viewer counts, usernames) is placeholder and differs from the Superdesign set.

## Secondary: Superdesign set

Made with [Superdesign](https://superdesign.dev). Each screen has a `.png` and the generated `.html` (Tailwind CDN + Iconify). The generation prompt tokens are in [design-system.md](design-system.md).

### Screens

| # | Screen | Files | Related issues |
|---|---|---|---|
| 01 | Main dashboard, 1440×900, "Gaming" preset (**chosen direction**) | [png](01-dashboard.png) · [html](01-dashboard.html) | #38 #42 #43 #44 #45 #46 #47 #48 #59 #64 |
| 02 | Narrow OBS dock, 400 px | [png](02-dashboard-obs-dock.png) · [html](02-dashboard-obs-dock.html) | #38 |
| 03 | Alternative: stronger hierarchy (not chosen, see notes) | [png](03-dashboard-alt-hierarchy.png) · [html](03-dashboard-alt-hierarchy.html) | — |
| 04 | Edit layout mode + Add widget panel | [png](04-edit-layout.png) · [html](04-edit-layout.html) | #38 #39 |
| 05 | Layouts manager + community explorer | [png](05-layouts-manager.png) · [html](05-layouts-manager.html) | #40 #85 |
| 06 | Import layout dialog (URL, validation, preview) | [png](06-layout-import.png) · [html](06-layout-import.html) | #40 #85 |
| 07 | Onboarding step 2 — Platforms | [png](07-onboarding-platforms.png) · [html](07-onboarding-platforms.html) | #49 |
| 08 | Onboarding step 3 — Sources (auto-detect) | [png](08-onboarding-sources.png) · [html](08-onboarding-sources.html) | #49 #27 #53 |
| 09 | Onboarding step 4 — Starting point presets | [png](09-onboarding-starting-point.png) · [html](09-onboarding-starting-point.html) | #49 #40 |
| 10 | Onboarding step 8 — Done + coachmarks | [png](10-onboarding-done-coachmarks.png) · [html](10-onboarding-done-coachmarks.html) | #49 |

### Decisions

- **Claude Design set is primary** (2026-12-01): its screens are consistent with each other; the Superdesign ones are not.
- **Dashboard base = 01.** Big informative top bar (total viewers in mono + per-platform row, large live uptime). 03 was rejected because it dropped chat timestamps, the first-time chatter badge, per-platform send checkboxes and half the moderation actions.
- **Layouts use dockview, not a 12-column grid** (2026-12-01, spike #8). The 12-col guides in the edit-mode mockups are outdated: edit mode shows drop zones for splitting and stacking tabs instead. The look of each widget is unchanged.
- **"Verified" on community layouts = passed CI schema validation**, not manual review (#85).

### Known gaps — fix in code, not in the mockups

The generator is not consistent across screens. When building, follow BRIEF.md §6 tokens over what a PNG shows:

- Primary actions must use the accent `#3B82F6` (Install / Continue are plain text in 05 and 07).
- Onboarding stepper differs per screen; the real one has 8 steps: Welcome, Platforms, Sources, Starting point, Widgets, Arrangement, Theme, Done (09 shows wrong step names).
- 04: chat send box sits at the top and Connections lists platforms instead of Streamer.bot / TikFinity / OBS.
- 10: coachmark markers 2 and 4 float in empty space; the dashboard behind is underpopulated.
- 06: dashboard behind the modal is almost invisible.
- Status dots (connections, LIVE) are too faint in 01.
- Sample data (viewer counts, usernames) varies between screens; it's placeholder.
- Onboarding steps 1, 5, 6, 7 were not mocked (Widgets ≈ 04's catalog, Arrangement ≈ 04's edit mode).
