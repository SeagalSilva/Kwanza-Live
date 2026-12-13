// Online Players modal listing all connected multiplayer players.
import { S } from "../../state.js";
import { t, fmtNum } from "../../i18n.js";
import { esc } from "../../utils.js";
import { svgUiIcon } from "../../data/icons.js";
import { isFresh } from "../../systems/presence.js";
import { getSessionJoinedAt } from "../../systems/hostSync.js";
import { openModal } from "../modal.js";
import {
  getSocialState,
  sendFriendRequest,
  invitePlayerToParty,
  invitePlayerToGuild
} from "../../systems/social.js";

export function openOnlinePlayersModal() {
  openModal({
    icon: () => svgUiIcon("profile"),
    title: () => t("onlinePlayers.title"),
    events: ["save", "socialUpdated", "lang"],
    render(body) {
      const playersList = [];

      if (S.profile) {
        playersList.push({
          uid: S.uid || "local",
          name: S.profile.username,
          city: S.currentCity || "kwanza_central",
          room: S.room || "world",
          isSelf: true,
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
            joinedAt: Number(p.joinedAt) || Number(p.t) || Date.now(),
            fresh: isFresh(p)
          });
        }
      }

      playersList.sort((a, b) => {
        if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
        return (a.joinedAt || 0) - (b.joinedAt || 0);
      });

      const totalOnline = playersList.length;
      const soc = getSocialState();
      const friendSet = new Set((soc?.friends || []).map((f) => f.uid));
      const inGuild = Boolean(soc?.guild);

      const itemsHtml = playersList.length === 0
        ? `<p class="muted center" style="padding:24px 0;">${esc(t("onlinePlayers.empty"))}</p>`
        : playersList.map((p) => {
          const isFriend = friendSet.has(p.uid);
          const actionsHtml = p.isSelf ? "" : `
            <div style="display:flex; gap:5px; flex-wrap:wrap; flex-shrink:0;">
              ${isFriend
                ? `<span class="inv-tag" style="color:#4ade80; border-color:rgba(74,222,128,0.3);">🤝 ${esc(t("soc.friendTag"))}</span>`
                : `<button type="button" class="btn alt small" data-op-friend="${esc(p.uid)}" data-op-name="${esc(p.name)}">+ ${esc(t("soc.tabFriends"))}</button>`
              }
              <button type="button" class="btn gold small" data-op-party="${esc(p.uid)}" data-op-name="${esc(p.name)}">+ ${esc(t("soc.tabParty"))}</button>
              ${inGuild ? `<button type="button" class="btn alt small" data-op-guild="${esc(p.uid)}" data-op-name="${esc(p.name)}">+ ${esc(t("soc.tabGuild"))}</button>` : ""}
            </div>
          `;
          return `
            <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap; padding:12px; margin-bottom:8px; background:rgba(255,255,255,0.03); border-radius:10px; border:1px solid rgba(255,255,255,0.08);">
              <div style="font-size:26px; width:42px; height:42px; display:flex; align-items:center; justify-content:center; background:rgba(255,255,255,0.06); border-radius:50%; flex-shrink:0;">
                ${p.isSelf ? "👤" : "🤠"}
              </div>
              <div style="flex:1; min-width:140px;">
                <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                  <b style="font-size:15px; color:${p.isSelf ? "#4ade80" : "#f8fafc"};">${esc(p.name)}</b>
                  ${p.isSelf ? `<span class="inv-tag" style="color:#4ade80; border-color:rgba(74,222,128,0.3);">${esc(t("onlinePlayers.you"))}</span>` : ""}
                  ${p.fresh ? `<span class="inv-tag" style="color:#38bdf8; border-color:rgba(56,189,248,0.3);">🟢 Online</span>` : `<span class="inv-tag muted">🟡 Idle</span>`}
                </div>
                <div style="font-size:12.5px; color:#94a3b8; margin-top:3px;">
                  📍 ${esc(t("onlinePlayers.city", { city: p.city }))} · 🗺️ ${esc(t("onlinePlayers.room", { room: p.room }))}
                </div>
              </div>
              ${actionsHtml}
            </div>
          `;
        }).join("");

      body.innerHTML = `
        <div style="margin-bottom:14px; display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; background:rgba(74,222,128,0.08); padding:10px 14px; border-radius:8px; border:1px solid rgba(74,222,128,0.2);">
          <span style="font-weight:600; color:#4ade80;">🟢 ${fmtNum(totalOnline)} ${esc(t("hud.onlinePlayers"))}</span>
          <small class="muted">${esc(t("onlinePlayers.status"))}</small>
        </div>
        <div style="max-height:360px; overflow-y:auto; padding-right:4px;">
          ${itemsHtml}
        </div>
      `;

      body.querySelectorAll("[data-op-friend]").forEach((btn) => {
        btn.onclick = () => {
          btn.disabled = true;
          sendFriendRequest(btn.dataset.opName, { targetUid: btn.dataset.opFriend, targetName: btn.dataset.opName });
        };
      });
      body.querySelectorAll("[data-op-party]").forEach((btn) => {
        btn.onclick = () => {
          btn.disabled = true;
          invitePlayerToParty(btn.dataset.opName, { targetUid: btn.dataset.opParty, targetName: btn.dataset.opName });
        };
      });
      body.querySelectorAll("[data-op-guild]").forEach((btn) => {
        btn.onclick = () => {
          btn.disabled = true;
          invitePlayerToGuild(btn.dataset.opName, { targetUid: btn.dataset.opGuild, targetName: btn.dataset.opName });
        };
      });
    }
  });
}
