// SPDX-License-Identifier: MIT
// Spike #3 — "HypeDesk Bridge" action for Streamer.bot 1.0.x: one Execute C# Code sub-action that HypeDesk calls with
// DoAction to reply and moderate (the WebSocket API has SendMessage but no reply/delete/timeout/ban requests).
// Args (all strings): hd_id, hd_op (reply|delete|timeout|untimeout|ban|unban|setTitle|setCategory|version, and the
// Twitch poll ops below), hd_platform (twitch|kick), hd_message, hd_replyId, hd_messageId, hd_user (login),
// hd_duration (seconds), hd_reason, hd_bot ("true"/"false"), hd_title, hd_category, hd_choices (one per line),
// hd_points, hd_pollId, hd_winningId.
// The result is broadcast back to WebSocket clients as a General.Custom event:
// {"hypedesk":"result","id":...,"ok":...,"version":N}. `version` answers on any platform; HypeDesk asks it on connect
// and offers a re-import when the imported pack is older than its BRIDGE_VERSION (#60).
// Stream info (#60): https://docs.streamer.bot/api/csharp/methods (SetChannelTitle, SetChannelGame, KickSetTitle,
// KickSetCategory). The category setters return the category set; the docs do not say what a failure returns, so
// null counts as refused (and an exception reports its message).
// Polls and predictions (#61, Twitch only): https://docs.streamer.bot/api/csharp/methods/twitch/polls and
// .../predictions (read 2026-12-15). Duration in seconds, as in Helix (the docs don't say). The docs give
// TwitchPredictionCreate(string, List<string>, int) but their example passes (title, firstOption, secondOption,
// duration): it is called through reflection, so the action compiles whichever this Streamer.bot has.
// YouTube is left out on purpose: it was not connected during the spike, and an untested CPH call that fails to
// compile would break the whole action.
using System;
using System.Collections.Generic;
using System.Reflection;

public class CPHInline
{
    private const int Version = 3;

    public bool Execute()
    {
        string id = Arg("hd_id"), op = Arg("hd_op"), platform = Arg("hd_platform");
        string user = Arg("hd_user"), reason = Arg("hd_reason");
        bool bot = Arg("hd_bot") == "true";
        int duration, points;
        int.TryParse(Arg("hd_duration"), out duration);
        int.TryParse(Arg("hd_points"), out points);
        string pollId = Arg("hd_pollId");
        bool ok = false;
        string error = "";
        try
        {
            if (op == "version") ok = true;
            else switch (platform + ":" + op)
            {
                case "twitch:reply": CPH.TwitchReplyToMessage(Arg("hd_message"), Arg("hd_replyId"), bot, true); ok = true; break;
                case "twitch:delete": ok = CPH.TwitchDeleteChatMessage(Arg("hd_messageId"), bot); break;
                case "twitch:timeout": ok = CPH.TwitchTimeoutUser(user, duration, reason, bot); break;
                case "twitch:untimeout": ok = CPH.TwitchUnbanUser(user, bot); break; // Twitch lifts timeouts with unban
                case "twitch:ban": ok = CPH.TwitchBanUser(user, reason, bot); break;
                case "twitch:unban": ok = CPH.TwitchUnbanUser(user, bot); break;
                case "kick:reply": CPH.KickReplyToMessage(Arg("hd_message"), Arg("hd_replyId"), bot, true); ok = true; break;
                case "kick:delete": ok = CPH.KickDeleteChatMessage(Arg("hd_messageId")); break;
                case "kick:timeout": ok = CPH.KickTimeoutUser(user, duration, reason, bot); break;
                case "kick:untimeout": ok = CPH.KickUnbanUser(user, bot); break;
                case "kick:ban": ok = CPH.KickBanUser(user, reason, bot); break;
                case "kick:unban": ok = CPH.KickUnbanUser(user, bot); break;
                case "twitch:setTitle": ok = CPH.SetChannelTitle(Arg("hd_title")); break;
                case "twitch:setCategory": ok = CPH.SetChannelGame(Arg("hd_category")) != null; break;
                case "kick:setTitle": ok = CPH.KickSetTitle(Arg("hd_title")); break;
                case "kick:setCategory": ok = CPH.KickSetCategory(Arg("hd_category")) != null; break;
                case "twitch:pollCreate": ok = CPH.TwitchPollCreate(Arg("hd_title"), Choices(), duration, points); break;
                case "twitch:pollTerminate": CPH.TwitchPollTerminate(pollId); ok = true; break;
                case "twitch:pollArchive": CPH.TwitchPollArchive(pollId); ok = true; break;
                case "twitch:predictionCreate": ok = PredictionCreate(Arg("hd_title"), Choices(), duration); break;
                case "twitch:predictionLock": CPH.TwitchPredictionLock(pollId); ok = true; break;
                case "twitch:predictionResolve": CPH.TwitchPredictionResolve(pollId, Arg("hd_winningId")); ok = true; break;
                case "twitch:predictionCancel": CPH.TwitchPredictionCancel(pollId); ok = true; break;
                default: error = "unsupported " + platform + ":" + op; break;
            }
        }
        catch (Exception e)
        {
            if (e is TargetInvocationException && e.InnerException != null) e = e.InnerException;
            error = e.GetType().Name + ": " + e.Message;
        }
        CPH.WebsocketBroadcastJson("{\"hypedesk\":\"result\",\"id\":\"" + Esc(id) + "\",\"op\":\"" + Esc(platform + ":" + op) +
            "\",\"ok\":" + (ok ? "true" : "false") + ",\"error\":\"" + Esc(error) + "\",\"version\":" + Version + "}");
        return true;
    }

    private List<string> Choices()
    {
        return new List<string>(Arg("hd_choices").Split(new[] { '\n' }, StringSplitOptions.RemoveEmptyEntries));
    }

    private bool PredictionCreate(string title, List<string> outcomes, int duration)
    {
        Type t = CPH.GetType();
        object r;
        MethodInfo list = t.GetMethod("TwitchPredictionCreate", new[] { typeof(string), typeof(List<string>), typeof(int) });
        if (list != null) r = list.Invoke(CPH, new object[] { title, outcomes, duration });
        else
        {
            MethodInfo two = t.GetMethod("TwitchPredictionCreate", new[] { typeof(string), typeof(string), typeof(string), typeof(int) });
            if (two == null || outcomes.Count != 2)
                throw new NotSupportedException("TwitchPredictionCreate with " + outcomes.Count + " outcomes");
            r = two.Invoke(CPH, new object[] { title, outcomes[0], outcomes[1], duration });
        }
        // The docs say it returns a string (presumably the prediction id); false, null or "" count as refused.
        return r != null && !(r is bool && !(bool)r) && !(r is string && (string)r == "");
    }

    private string Arg(string name)
    {
        string value;
        return CPH.TryGetArg(name, out value) && value != null ? value : "";
    }

    private static string Esc(string s)
    {
        return (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\n", "\\n").Replace("\r", "");
    }
}
