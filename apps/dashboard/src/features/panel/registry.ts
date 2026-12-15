// SPDX-License-Identifier: AGPL-3.0-only
import { createWidgetRegistry } from "@hypedesk/widget-sdk";
import { activeViewersWidget } from "./widgets/active-viewers/index.tsx";
import { activityFeed } from "./widgets/activity-feed/index.tsx";
import { alertQueue } from "./widgets/alert-queue/index.tsx";
import { chat } from "./widgets/chat/index.ts";
import { clock } from "./widgets/clock/index.tsx";
import { connectionStatus } from "./widgets/connection-status/index.tsx";
import { goLive } from "./widgets/go-live/index.tsx";
import { goals } from "./widgets/goals/index.tsx";
import { obs } from "./widgets/obs/index.tsx";
import { polls } from "./widgets/polls/index.tsx";
import { quickNotes } from "./widgets/quick-notes/index.tsx";
import { sendMessage } from "./widgets/send-message/index.tsx";
import { streamInfo } from "./widgets/stream-info/index.tsx";
import { topGifters } from "./widgets/top-gifters/index.tsx";
import { userCard } from "./widgets/user-card/index.tsx";
import { viewerMetrics } from "./widgets/viewer-metrics/index.tsx";

// Built-in widgets register here as they land (#42–#48); until then panels show a placeholder.
export const registry = createWidgetRegistry();
registry.register(activityFeed);
registry.register(chat);
registry.register(sendMessage);
registry.register(topGifters);
registry.register(connectionStatus);
registry.register(viewerMetrics);
registry.register(goLive);
registry.register(userCard);
registry.register(activeViewersWidget);
registry.register(quickNotes);
registry.register(clock);
registry.register(alertQueue);
registry.register(goals);
registry.register(obs);
registry.register(streamInfo);
registry.register(polls);
