// Online Players modal listing all connected multiplayer players and the active Sync Host.
import { S } from "../../state.js";
import { t, fmtNum } from "../../i18n.js";
import { esc } from "../../utils.js";
import { svgUiIcon } from "../../data/icons.js";
import { isFresh } from "../../systems/presence.js";
import { getCurrentHost, isLocalAdminAccount, getSessionJoinedAt } from "../../systems/hostSync.js";
import { openModal } from "../modal.js";

export function openOnlinePlayersModal() {
  openModal({
    icon: () => svgUiIcon("profile"),
    title: () => t("onlinePlayers.title"),
    events: ["save", "lang", "hostChanged"],
    render(body) {
      const host = getCurrentHost();
      const hostUid = host?.uid || null;
      const playersList = [];

      if (S.profile) {
        playersList.push({
          uid: S.uid || "local",
          name: S.profile.username,
          city: S.currentCity || "kwanza_central",
          room: S.room || "world",
          isSelf: true,
          isAdmin: isLocalAdminAccount(),
          isHost: Boolean(S.uid && hostUid === S.uid),
          joinedAt: getSessionJoinedAt(),
          fresh: true
        });
      }

      if (S.players && typeof S.players === "object") {
        for (const [uid, p] of Object.entries(S.players)) {
          if (!p || !p.name) continue;
          playersList.push({
            uid,
            name: p.name,
            city: p.city || "kwanza_central",
            room: p.room || "world",
            isSelf: false,
            isAdmin: Boolean(p.isAdmin),
            isHost: hostUid === uid,
            joinedAt: Number(p.joinedAt) || Number(p.t) || Date.now(),
            fresh: isFresh(p)
          });
        }
      }

      playersList.sort((a, b) => {
        if (a.isHost !== b.isHost) return a.isHost ? -1 : 1;
        return (a.joinedAt || 0) - (b.joinedAt || 0);
      });

      const totalOnline = playersList.length;
      const hostBannerText = host
        ? t("onlinePlayers.hostBanner", { name: host.name || "?" })
        : t("onlinePlayers.hostNone");

      const itemsHtml = playersList.length === 0
        ? `<p class="muted center" style="padding:24px 0;">${esc(t("onlinePlayers.empty"))}</p>`
        : playersList.map((p) => {
          const hostBadge = p.isHost
            ? `<span class="inv-tag" style="color:#f5c518; border-color:rgba(245,197,24,0.45); background:rgba(245,197,24,0.12);">${esc(p.isAdmin ? t("onlinePlayers.hostAdminBadge") : t("onlinePlayers.hostBadge"))}</span>`
            : "";
          return `
            <div style="display:flex; align-items:center; gap:12px; padding:12px; margin-bottom:8px; background:${p.isHost ? "rgba(245,197,24,0.06)" : "rgba(255,255,255,0.03)"}; border-radius:10px; border:1px solid ${p.isHost ? "rgba(245,197,24,0.35)" : "rgba(255,255,255,0.08)"};">
              <div style="font-size:28px; width:44px; height:44px; display:flex; align-items:center; justify-content:center; background:rgba(255,255,255,0.06); border-radius:50%;">
                ${p.isHost ? (p.isAdmin ? "👑" : "⭐") : (p.isSelf ? "👤" : "🤠")}
              </div>
              <div style="flex:1; min-width:0;">
                <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                  <b style="font-size:15px; color:${p.isSelf ? "#4ade80" : "#f8fafc"};">${esc(p.name)}</b>
                  ${p.isSelf ? `<span class="inv-tag" style="color:#4ade80; border-color:rgba(74,222,128,0.3);">${esc(t("onlinePlayers.you"))}</span>` : ""}
                  ${hostBadge}
                  ${p.fresh ? `<span class="inv-tag" style="color:#38bdf8; border-color:rgba(56,189,248,0.3);">🟢 Online</span>` : `<span class="inv-tag muted">🟡 Idle</span>`}
                </div>
                <div style="font-size:12.5px; color:#94a3b8; margin-top:3px;">
                  📍 ${esc(t("onlinePlayers.city", { city: p.city }))} · 🗺️ ${esc(t("onlinePlayers.room", { room: p.room }))}
                </div>
              </div>
            </div>
          `;
        }).join("");

      body.innerHTML = `
        <div style="margin-bottom:10px; display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; background:rgba(74,222,128,0.08); padding:10px 14px; border-radius:8px; border:1px solid rgba(74,222,128,0.2);">
          <span style="font-weight:600; color:#4ade80;">🟢 ${fmtNum(totalOnline)} ${esc(t("hud.onlinePlayers"))}</span>
          <small class="muted">${esc(t("onlinePlayers.status"))}</small>
        </div>
        <div style="margin-bottom:14px; display:flex; align-items:center; gap:8px; background:rgba(245,197,24,0.08); padding:8px 14px; border-radius:8px; border:1px solid rgba(245,197,24,0.25); font-size:12.5px; color:#f5c518; font-weight:600;">
          <span>${host?.isAdmin ? "👑" : "⭐"}</span>
          <span>${esc(hostBannerText)}</span>
        </div>
        <div style="max-height:360px; overflow-y:auto; padding-right:4px;">
          ${itemsHtml}
        </div>
      `;
    }
  });
}
