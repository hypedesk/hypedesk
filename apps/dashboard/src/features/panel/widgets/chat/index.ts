// SPDX-License-Identifier: AGPL-3.0-only
// Unified chat (#42): every platform in one virtualized list.
import { defineWidget, platformValues } from "@hypedesk/widget-sdk";
import { z } from "zod";
import { Chat } from "./Chat.tsx";
import { ChatHeader } from "./ChatHeader.tsx";

// English fallbacks; the settings form shows the `chat.settings.*` translations.
export const chatSettings = z.object({
  platforms: z
    .array(z.enum(platformValues))
    .meta({ title: "Platforms", description: "Show messages from these platforms only." }),
  showTimestamps: z
    .boolean()
    .meta({ title: "Show timestamps", description: "The time each message was sent." }),
  showBadges: z.boolean().meta({
    title: "Show badges",
    description: "Badges such as moderator, VIP or subscriber before each name.",
  }),
  highlightMentions: z.boolean().meta({
    title: "Highlight mentions",
    description: "Highlight messages that mention one of your names.",
  }),
  mentionNames: z.array(z.string()).meta({
    title: "Your names",
    description:
      "Mentions of your connected accounts are always highlighted. Add other names here, one per line, without @.",
  }),
  highlightFirstMessage: z.boolean().meta({
    title: "Highlight first-time chatters",
    description: "Mark the first message a viewer ever sends in your channel.",
  }),
  deletedMessages: z.enum(["strike", "hide"]).meta({
    title: "Deleted messages",
    description: "What to do with messages a moderator removes.",
  }),
});
export type ChatSettings = z.infer<typeof chatSettings>;

export const chat = defineWidget<ChatSettings>({
  id: "core.chat",
  name: "Unified chat",
  description: "Chat from every platform in one list",
  icon: "chat",
  category: "chat",
  minSize: { width: 240, height: 160 },
  settingsSchema: chatSettings,
  defaultSettings: {
    platforms: [...platformValues],
    showTimestamps: true,
    showBadges: true,
    highlightMentions: true,
    mentionNames: [],
    highlightFirstMessage: true,
    deletedMessages: "strike",
  },
  component: Chat,
  header: ChatHeader,
});
