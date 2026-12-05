# @hypedesk/widget-sdk

API for building HypeDesk dashboard widgets. MIT licensed, so widgets can use any license.

## Define a widget

```ts
import { createElement } from "react";
import { z } from "zod";
import {
  defineWidget,
  platformValues,
  useViewerStats,
  type WidgetProps,
} from "@hypedesk/widget-sdk";

const settingsSchema = z.object({
  platforms: z.array(z.enum(platformValues)),
  label: z.string().max(40),
});

function ViewerCount({ settings }: WidgetProps<z.infer<typeof settingsSchema>>) {
  const total = useViewerStats()
    .filter((s) => settings.platforms.includes(s.platform))
    .reduce((sum, s) => sum + s.viewers, 0);
  return createElement("output", null, `${settings.label}: ${total}`);
}

export const viewerCount = defineWidget({
  id: "example.viewer-count", // <namespace>.<name>, kebab-case
  name: "Viewer count",
  description: "Total viewers across the selected platforms.",
  icon: "eye",
  category: "metrics",
  settingsSchema,
  defaultSettings: { platforms: [...platformValues], label: "Viewers" },
  component: ViewerCount,
});
```

Full example with tests: [`examples/viewer-count.ts`](examples/viewer-count.ts).

`defineWidget` throws on a malformed id or on `defaultSettings` that fail `settingsSchema`. Widgets style themselves with theme tokens only (BRIEF §10).

## Settings and instances

A widget can be added many times; each instance has its own `instanceId` and settings.

- `resolveSettings(def, stored)`: shallow-merges the stored settings (possibly partial, e.g. `{}`) over `defaultSettings` and validates them.
- `settingsJsonSchema(def)`: the settings as JSON Schema, for the settings form and AI/MCP.
- `setSettings(patch)` (a prop): changes this instance's own settings without the settings form. The patch is merged over the stored settings, validated with `settingsSchema` (it throws when invalid) and saved in the layout.
- `header` (optional, in the definition): a component with the same props, rendered in the panel header while the instance is the active tab of its group. Keep it compact, e.g. filter chips that call `setSettings`.
- `createWidgetRegistry()`: `register(def)` (duplicate ids throw), `get(id)`, `list()`.

## Hooks

Widgets render inside `<WidgetHostProvider host={host}>`, provided by the dashboard. Hooks throw outside it.

| Hook                      | Returns / calls                                                                         |
| ------------------------- | --------------------------------------------------------------------------------------- |
| `useChatMessages(cb)`     | `cb(ChatMessage)` for every message from every source                                   |
| `useStreamEvents(cb)`     | `cb(StreamEvent)`                                                                       |
| `useMessageDeletions(cb)` | `cb(MessageDeletion)`: by message id or by user                                         |
| `useViewerStats()`        | latest `ViewerStats[]`, one per platform                                                |
| `useSourceStatus()`       | `SourceState[]`: id, platform, kind, status, detail, capabilities, unsupported, account |
| `useWidgetActions()`      | `sendMessage`, `deleteMessage`, `timeout`, `ban`, `updateStreamInfo`, `reconnect`       |

`SourceState.detail` and each `unsupported` reason are a `Message` (`{ code, params? }`): a stable code to translate, not a sentence (BRIEF §4).

Callbacks may change between renders without resubscribing. Filter by platform in the widget. Actions are addressed by platform (except `reconnect(sourceId)`, one source); the core picks the source and rate-limits sends, and an action rejects when no connected source supports it.

## Event types

`ChatMessage`, `StreamEvent`, `UnifiedUser`, `Platform`, … are generated from the MIT JSON Schemas in [`schemas/`](../../schemas) into `src/generated/events.ts`, because `@hypedesk/shared` (where the zod schemas live) is AGPL. After changing the event model, regenerate both:

```sh
bun run --filter @hypedesk/shared schemas
bun run --filter @hypedesk/widget-sdk types
```

A test fails when the generated file is stale.
