// SPDX-License-Identifier: AGPL-3.0-only
// REST for polls and predictions (#61), mounted at /api/polls. The state also goes out as `polls` frames
// on /api/ws. Twitch only: no Kick poll API, YouTube untested.
import { PollAction } from "@hypedesk/shared";
import { Hono } from "hono";
import type { Bus } from "../bus/index.ts";
import type { Polls } from "../polls/index.ts";
import { errorBody, parseBody } from "./http.ts";

export function pollRoutes(polls: Polls, bus: Pick<Bus, "actionSource">) {
  return new Hono()
    .get("/", (c) => c.json(polls.state()))
    .post("/", async (c) => {
      const p = await parseBody(c, PollAction);
      if (p.error) return p.error;
      const source = bus.actionSource("twitch");
      if (!source?.poll || !source.capabilities.polls) {
        const why = source?.unsupported?.polls ?? { code: "polls.noSource" };
        return c.json(errorBody(why.code, why.params ? { params: why.params } : undefined), 409);
      }
      try {
        await source.poll(p.data);
      } catch (e) {
        return c.json(errorBody(e), 502);
      }
      return new Response(null, { status: 204 });
    });
}
