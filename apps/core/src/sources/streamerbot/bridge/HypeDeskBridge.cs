// SPDX-License-Identifier: MIT
// Spike #3 — "HypeDesk Bridge" action for Streamer.bot 1.0.x: one Execute C# Code sub-action that HypeDesk calls with
// DoAction to reply and moderate (the WebSocket API has SendMessage but no reply/delete/timeout/ban requests).
// Args (all strings): hd_id, hd_op (reply|delete|timeout|untimeout|ban|unban), hd_platform (twitch|kick),
// hd_message, hd_replyId, hd_messageId, hd_user (login), hd_duration (seconds), hd_reason, hd_bot ("true"/"false").
// The result is broadcast back to WebSocket clients as a General.Custom event: {"hypedesk":"result","id":...,"ok":...}.
// YouTube is left out on purpose: it was not connected during the spike, and an untested CPH call that fails to
// compile would break the whole action.
using System;

public class CPHInline
{
    public bool Execute()
    {
        string id = Arg("hd_id"), op = Arg("hd_op"), platform = Arg("hd_platform");
        string user = Arg("hd_user"), reason = Arg("hd_reason");
        bool bot = Arg("hd_bot") == "true";
        int duration;
        int.TryParse(Arg("hd_duration"), out duration);
        bool ok = false;
        string error = "";
        try
        {
            switch (platform + ":" + op)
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
                default: error = "unsupported " + platform + ":" + op; break;
            }
        }
        catch (Exception e)
        {
            error = e.GetType().Name + ": " + e.Message;
        }
        CPH.WebsocketBroadcastJson("{\"hypedesk\":\"result\",\"id\":\"" + Esc(id) + "\",\"op\":\"" + Esc(platform + ":" + op) +
            "\",\"ok\":" + (ok ? "true" : "false") + ",\"error\":\"" + Esc(error) + "\"}");
        return true;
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
