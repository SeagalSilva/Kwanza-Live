// Unified Social Hub Modal: Friends, Party (Grupo), Guild (Guilda), and Referral & 10% Pool Rewards.
import { bal, S } from "../../state.js";
import { t, fmtNum } from "../../i18n.js";
import { esc } from "../../utils.js";
import { svgUiIcon } from "../../data/icons.js";
import { curIcon } from "../../data/currencies.js";
import { openModal } from "../modal.js";
import { toast } from "../toast.js";
import {
  isNotificationSupported,
  getNotificationPermission,
  requestNotificationPermission
} from "../../systems/notifications.js";
import {
  GUILD_CREATION_COST_SILVER,
  getSocialState,
  refreshSocialState,
  sendFriendRequest,
  respondFriendRequest,
  cancelFriendRequest,
  removeFriendByUid,
  createSocialParty,
  invitePlayerToParty,
  respondPartyInvite,
  leaveSocialParty,
  kickSocialPartyMember,
  searchGuilds,
  createSocialGuild,
  joinSocialGuild,
  invitePlayerToGuild,
  respondGuildInvite,
  leaveSocialGuild,
  setGuildRole,
  kickGuildMemberByUid,
  sendGuildChatMessage,
  donateBronzeToGuild,
  bindReferralCode,
  claimReferralMilestoneReward,
  claimReferralWelcome
} from "../../systems/social.js";

function copyToClipboard(text) {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text).then(() => true).catch(() => fallbackCopy(text));
  }
  return Promise.resolve(fallbackCopy(text));
}

function fallbackCopy(text) {
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch (_) {
    return false;
  }
}

export function openSocialModal(initialTab = "friends") {
  let tab = ["friends", "party", "guild", "referral"].includes(initialTab) ? initialTab : "friends";
  let guildList = [];
  let guildSearchQuery = "";
  let guildListLoaded = false;
  let guildSubTab = "members"; // "members" | "chat" | "treasury"
  let busy = false;
  let closed = false;

  const loadGuildDirectory = async (q = guildSearchQuery) => {
    guildList = await searchGuilds(q);
    guildListLoaded = true;
    if (!closed) api.repaint();
  };

  const api = openModal({
    wide: true,
    icon: () => svgUiIcon(tab === "guild" ? "guild" : tab === "party" ? "party" : tab === "referral" ? "referral" : "friends"),
    title: () => t("soc.title"),
    events: ["socialUpdated", "save", "lang", "notifications:changed"],
    onClose: () => { closed = true; },
    render(body) {
      const soc = getSocialState();
      if (!soc) {
        body.innerHTML = `<div class="dun-loading">${esc(t("loading"))}</div>`;
        return;
      }

      const fBadge = (soc.friendReqIn?.length || 0);
      const pBadge = (soc.partyInvites?.length || 0);
      const gBadge = (soc.guildInvites?.length || 0);

      let contentHtml = "";
      if (tab === "friends") contentHtml = renderFriendsTab(soc, busy);
      else if (tab === "party") contentHtml = renderPartyTab(soc, busy);
      else if (tab === "guild") contentHtml = renderGuildTab(soc, { guildList, guildListLoaded, guildSearchQuery, guildSubTab, busy });
      else contentHtml = renderReferralTab(soc, busy);

      body.innerHTML = `
        <div class="soc-wrap">
          <div class="tabs soc-tabs">
            <button type="button" class="${tab === "friends" ? "on" : ""}" data-soc-tab="friends">
              🤝 ${esc(t("soc.tabFriends"))} ${fBadge > 0 ? `<span class="ws-tab-badge">${fBadge}</span>` : ""}
            </button>
            <button type="button" class="${tab === "party" ? "on" : ""}" data-soc-tab="party">
              ⚔️ ${esc(t("soc.tabParty"))} ${pBadge > 0 ? `<span class="ws-tab-badge">${pBadge}</span>` : ""}
            </button>
            <button type="button" class="${tab === "guild" ? "on" : ""}" data-soc-tab="guild">
              🏰 ${esc(t("soc.tabGuild"))} ${gBadge > 0 ? `<span class="ws-tab-badge">${gBadge}</span>` : ""}
            </button>
            <button type="button" class="${tab === "referral" ? "on" : ""}" data-soc-tab="referral">
              🔗 ${esc(t("soc.tabReferral"))}
            </button>
          </div>
          <div class="soc-panel">${contentHtml}</div>
        </div>
      `;

      wireHandlers(body, soc);
    }
  });

  function wireHandlers(body, soc) {
    body.querySelectorAll("[data-soc-tab]").forEach((btn) => {
      btn.onclick = () => {
        tab = btn.dataset.socTab;
        if (tab === "guild" && !soc.guild && !guildListLoaded) {
          loadGuildDirectory("");
        }
        api.repaint();
      };
    });

    const runBusy = async (fn) => {
      if (busy) return;
      busy = true;
      try {
        await fn();
      } finally {
        busy = false;
        if (!closed) api.repaint();
      }
    };

    // --- FRIENDS ---
    const friendNotifBtn = body.querySelector("#soc-friend-notif-btn");
    if (friendNotifBtn) {
      friendNotifBtn.onclick = async () => {
        await requestNotificationPermission();
        if (!closed) api.repaint();
      };
    }
    const addFriendForm = body.querySelector("#soc-friend-add-form");
    if (addFriendForm) {
      addFriendForm.onsubmit = (e) => {
        e.preventDefault();
        const val = addFriendForm.querySelector("input")?.value?.trim();
        if (!val) return;
        runBusy(() => sendFriendRequest(val));
      };
    }
    body.querySelectorAll("[data-fr-accept]").forEach((b) => {
      b.onclick = () => runBusy(() => respondFriendRequest(b.dataset.frAccept, true));
    });
    body.querySelectorAll("[data-fr-decline]").forEach((b) => {
      b.onclick = () => runBusy(() => respondFriendRequest(b.dataset.frDecline, false));
    });
    body.querySelectorAll("[data-fr-cancel]").forEach((b) => {
      b.onclick = () => runBusy(() => cancelFriendRequest(b.dataset.frCancel));
    });
    body.querySelectorAll("[data-fr-remove]").forEach((b) => {
      b.onclick = () => runBusy(() => removeFriendByUid(b.dataset.frRemove));
    });
    body.querySelectorAll("[data-fr-party]").forEach((b) => {
      b.onclick = () => runBusy(() => invitePlayerToParty(b.dataset.frName, { targetUid: b.dataset.frParty, targetName: b.dataset.frName }));
    });
    body.querySelectorAll("[data-fr-guild]").forEach((b) => {
      b.onclick = () => runBusy(() => invitePlayerToGuild(b.dataset.frName, { targetUid: b.dataset.frGuild, targetName: b.dataset.frName }));
    });

    // --- PARTY ---
    const createPartyBtn = body.querySelector("#soc-party-create");
    if (createPartyBtn) createPartyBtn.onclick = () => runBusy(() => createSocialParty());
    const leavePartyBtn = body.querySelector("#soc-party-leave");
    if (leavePartyBtn) leavePartyBtn.onclick = () => runBusy(() => leaveSocialParty());
    const partyInviteForm = body.querySelector("#soc-party-invite-form");
    if (partyInviteForm) {
      partyInviteForm.onsubmit = (e) => {
        e.preventDefault();
        const val = partyInviteForm.querySelector("input")?.value?.trim();
        if (!val) return;
        runBusy(() => invitePlayerToParty(val));
      };
    }
    body.querySelectorAll("[data-party-accept]").forEach((b) => {
      b.onclick = () => runBusy(() => respondPartyInvite(b.dataset.partyAccept, true));
    });
    body.querySelectorAll("[data-party-decline]").forEach((b) => {
      b.onclick = () => runBusy(() => respondPartyInvite(b.dataset.partyDecline, false));
    });
    body.querySelectorAll("[data-party-kick]").forEach((b) => {
      b.onclick = () => runBusy(() => kickSocialPartyMember(b.dataset.partyKick));
    });

    // --- GUILD ---
    body.querySelectorAll("[data-g-sub]").forEach((b) => {
      b.onclick = () => {
        guildSubTab = b.dataset.gSub;
        api.repaint();
      };
    });
    body.querySelectorAll("[data-gi-accept]").forEach((b) => {
      b.onclick = () => runBusy(() => respondGuildInvite(b.dataset.giAccept, true));
    });
    body.querySelectorAll("[data-gi-decline]").forEach((b) => {
      b.onclick = () => runBusy(() => respondGuildInvite(b.dataset.giDecline, false));
    });
    const guildCreateForm = body.querySelector("#soc-guild-create-form");
    if (guildCreateForm) {
      guildCreateForm.onsubmit = (e) => {
        e.preventDefault();
        const guildName = guildCreateForm.querySelector("[name='guildName']")?.value?.trim() || "";
        const tag = guildCreateForm.querySelector("[name='tag']")?.value?.trim() || "";
        const description = guildCreateForm.querySelector("[name='description']")?.value?.trim() || "";
        runBusy(() => createSocialGuild({ guildName, tag, description }));
      };
    }
    const guildSearchForm = body.querySelector("#soc-guild-search-form");
    if (guildSearchForm) {
      guildSearchForm.onsubmit = (e) => {
        e.preventDefault();
        guildSearchQuery = guildSearchForm.querySelector("input")?.value?.trim() || "";
        loadGuildDirectory(guildSearchQuery);
      };
    }
    body.querySelectorAll("[data-guild-join]").forEach((b) => {
      b.onclick = () => runBusy(() => joinSocialGuild(b.dataset.guildJoin));
    });
    const guildLeaveBtn = body.querySelector("#soc-guild-leave");
    if (guildLeaveBtn) guildLeaveBtn.onclick = () => runBusy(() => leaveSocialGuild());
    const guildInviteForm = body.querySelector("#soc-guild-invite-form");
    if (guildInviteForm) {
      guildInviteForm.onsubmit = (e) => {
        e.preventDefault();
        const val = guildInviteForm.querySelector("input")?.value?.trim();
        if (!val) return;
        runBusy(() => invitePlayerToGuild(val));
      };
    }
    body.querySelectorAll("[data-guild-role]").forEach((b) => {
      b.onclick = () => runBusy(() => setGuildRole(b.dataset.guildUid, b.dataset.guildRole));
    });
    body.querySelectorAll("[data-guild-kick]").forEach((b) => {
      b.onclick = () => runBusy(() => kickGuildMemberByUid(b.dataset.guildKick));
    });
    const guildChatForm = body.querySelector("#soc-guild-chat-form");
    if (guildChatForm) {
      guildChatForm.onsubmit = (e) => {
        e.preventDefault();
        const inp = guildChatForm.querySelector("input");
        const val = inp?.value?.trim();
        if (!val) return;
        inp.value = "";
        runBusy(() => sendGuildChatMessage(val));
      };
    }
    const guildDonateForm = body.querySelector("#soc-guild-donate-form");
    if (guildDonateForm) {
      guildDonateForm.onsubmit = (e) => {
        e.preventDefault();
        const amt = Number(guildDonateForm.querySelector("input")?.value || 0);
        if (amt > 0) runBusy(() => donateBronzeToGuild(amt));
      };
    }
    body.querySelectorAll("[data-guild-donate-preset]").forEach((b) => {
      b.onclick = () => runBusy(() => donateBronzeToGuild(Number(b.dataset.guildDonatePreset) || 50));
    });

    // --- REFERRAL ---
    const copyLinkBtn = body.querySelector("#soc-ref-copy-link");
    if (copyLinkBtn) {
      copyLinkBtn.onclick = async () => {
        const ok = await copyToClipboard(copyLinkBtn.dataset.link || "");
        toast(ok ? t("soc.linkCopied") : t("msg.error"), ok ? "good" : "bad");
      };
    }
    const copyCodeBtn = body.querySelector("#soc-ref-copy-code");
    if (copyCodeBtn) {
      copyCodeBtn.onclick = async () => {
        const ok = await copyToClipboard(copyCodeBtn.dataset.code || "");
        toast(ok ? t("soc.codeCopied") : t("msg.error"), ok ? "good" : "bad");
      };
    }
    const bindRefForm = body.querySelector("#soc-ref-bind-form");
    if (bindRefForm) {
      bindRefForm.onsubmit = (e) => {
        e.preventDefault();
        const code = bindRefForm.querySelector("input")?.value?.trim();
        if (!code) return;
        runBusy(() => bindReferralCode(code));
      };
    }
    const claimWelcomeBtn = body.querySelector("#soc-ref-claim-welcome");
    if (claimWelcomeBtn) claimWelcomeBtn.onclick = () => runBusy(() => claimReferralWelcome());
    body.querySelectorAll("[data-ref-milestone]").forEach((b) => {
      b.onclick = () => runBusy(() => claimReferralMilestoneReward(b.dataset.refMilestone));
    });
  }

  refreshSocialState().then(() => {
    if (!closed && tab === "guild" && !S.social?.guild && !guildListLoaded) {
      loadGuildDirectory("");
    } else if (!closed) {
      api.repaint();
    }
  });
}

function renderFriendsTab(soc, busy) {
  const canGuildInvite = Boolean(soc.guild);
  const showNotifPrompt = isNotificationSupported() && getNotificationPermission() !== "granted";
  const incomingHtml = (soc.friendReqIn || []).map((r) => {
    const senderUid = r.fromUid || r.uid || "";
    const senderName = r.fromName || r.name || "Jogador";
    return `
      <div class="soc-row">
        <div class="soc-row-main">
          <b>🤝 ${esc(senderName)}</b>
          <small>${esc(t("soc.incomingRequest"))}</small>
        </div>
        <div class="soc-row-acts">
          <button type="button" class="btn ok small" data-fr-accept="${esc(senderUid)}" ${busy || !senderUid ? "disabled" : ""}>${esc(t("soc.accept"))}</button>
          <button type="button" class="btn alt small" data-fr-decline="${esc(senderUid)}" ${busy || !senderUid ? "disabled" : ""}>${esc(t("soc.decline"))}</button>
        </div>
      </div>
    `;
  }).join("");

  const outgoingHtml = (soc.friendReqOut || []).map((r) => {
    const targetUid = r.toUid || r.uid || "";
    const targetName = r.toName || r.name || targetUid || "Jogador";
    return `
      <div class="soc-row">
        <div class="soc-row-main">
          <b>⏳ ${esc(targetName)}</b>
          <small>${esc(t("soc.pendingOut"))}</small>
        </div>
        <div class="soc-row-acts">
          <button type="button" class="btn alt small" data-fr-cancel="${esc(targetUid)}" ${busy || !targetUid ? "disabled" : ""}>${esc(t("soc.cancel"))}</button>
        </div>
      </div>
    `;
  }).join("");

  const friendsHtml = (soc.friends || []).length === 0
    ? `<p class="soc-empty">${esc(t("soc.friendsEmpty"))}</p>`
    : soc.friends.map((f) => {
      const online = Boolean(S.players?.[f.uid]);
      return `
        <div class="soc-row">
          <div class="soc-row-main">
            <div class="soc-name-line">
              <span class="soc-dot ${online ? "on" : ""}"></span>
              <b>${esc(f.name)}</b>
              ${f.inGuildTag ? `<span class="soc-tag">[${esc(f.inGuildTag)}]</span>` : ""}
            </div>
            <small>${online ? esc(t("soc.statusOnline")) : esc(t("soc.statusOffline"))}</small>
          </div>
          <div class="soc-row-acts">
            <button type="button" class="btn gold small" data-fr-party="${esc(f.uid)}" data-fr-name="${esc(f.name)}" ${busy ? "disabled" : ""}>+ ${esc(t("soc.tabParty"))}</button>
            ${canGuildInvite && !f.inGuildTag ? `<button type="button" class="btn alt small" data-fr-guild="${esc(f.uid)}" data-fr-name="${esc(f.name)}" ${busy ? "disabled" : ""}>+ ${esc(t("soc.tabGuild"))}</button>` : ""}
            <button type="button" class="btn bad small" data-fr-remove="${esc(f.uid)}" ${busy ? "disabled" : ""}>✕</button>
          </div>
        </div>
      `;
    }).join("");

  return `
    <div class="soc-stack">
      <form id="soc-friend-add-form" class="soc-card soc-inline-form">
        <input type="text" maxlength="40" placeholder="${esc(t("soc.friendInputPh"))}" autocomplete="off">
        <button type="submit" class="btn gold small" ${busy ? "disabled" : ""}>+ ${esc(t("soc.addFriend"))}</button>
      </form>
      ${showNotifPrompt ? `
        <div class="soc-card" style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px;background:rgba(245,197,24,0.08);border:1px solid rgba(245,197,24,0.3);font-size:12px;">
          <span class="soc-muted" style="line-height:1.3;">${esc(t("notif.friendHint"))}</span>
          <button id="soc-friend-notif-btn" type="button" class="btn alt small">${esc(t("notif.enableBtn"))}</button>
        </div>
      ` : ""}
      ${incomingHtml ? `<div class="soc-card"><h4>📩 ${esc(t("soc.pendingRequests"))} (${soc.friendReqIn.length})</h4>${incomingHtml}</div>` : ""}
      ${outgoingHtml ? `<div class="soc-card"><h4>📤 ${esc(t("soc.sentRequests"))}</h4>${outgoingHtml}</div>` : ""}
      <div class="soc-card">
        <h4>🤝 ${esc(t("soc.friendsList"))} (${(soc.friends || []).length})</h4>
        ${friendsHtml}
      </div>
    </div>
  `;
}

function renderPartyTab(soc, busy) {
  const party = soc.party;
  const invitesHtml = (soc.partyInvites || []).map((inv) => `
    <div class="soc-row">
      <div class="soc-row-main">
        <b>⚔️ ${esc(t("soc.partyOf", { name: inv.leaderName }))}</b>
        <small>${inv.membersCount}/${inv.maxMembers} ${esc(t("soc.membersWord"))}</small>
      </div>
      <div class="soc-row-acts">
        <button type="button" class="btn ok small" data-party-accept="${esc(inv.partyId)}" ${busy ? "disabled" : ""}>${esc(t("soc.accept"))}</button>
        <button type="button" class="btn alt small" data-party-decline="${esc(inv.partyId)}" ${busy ? "disabled" : ""}>${esc(t("soc.decline"))}</button>
      </div>
    </div>
  `).join("");

  if (!party) {
    return `
      <div class="soc-stack">
        ${invitesHtml ? `<div class="soc-card"><h4>📨 ${esc(t("soc.partyInvites"))}</h4>${invitesHtml}</div>` : ""}
        <div class="soc-card soc-center-box">
          <div style="font-size:32px;">⚔️</div>
          <h4>${esc(t("soc.noPartyTitle"))}</h4>
          <p class="soc-muted">${esc(t("soc.noPartyDesc"))}</p>
          <button type="button" id="soc-party-create" class="btn gold" ${busy ? "disabled" : ""}>${esc(t("soc.createParty"))}</button>
        </div>
      </div>
    `;
  }

  const isLeader = party.leaderUid === soc.uid;
  const membersHtml = (party.members || []).map((m) => `
    <div class="soc-row">
      <div class="soc-row-main">
        <b>${m.uid === party.leaderUid ? "👑 " : "🛡️ "}${esc(m.name)}</b>
        <small>${m.uid === party.leaderUid ? esc(t("soc.leader")) : esc(t("soc.member"))}</small>
      </div>
      <div class="soc-row-acts">
        ${isLeader && m.uid !== soc.uid ? `<button type="button" class="btn bad small" data-party-kick="${esc(m.uid)}" ${busy ? "disabled" : ""}>${esc(t("soc.kick"))}</button>` : ""}
      </div>
    </div>
  `).join("");

  return `
    <div class="soc-stack">
      <div class="soc-card">
        <div class="soc-card-head">
          <h4>⚔️ ${esc(t("soc.yourParty"))} (${(party.members || []).length}/${party.maxMembers || 4})</h4>
          <button type="button" id="soc-party-leave" class="btn bad small" ${busy ? "disabled" : ""}>${esc(t("soc.leaveParty"))}</button>
        </div>
        ${membersHtml}
      </div>
      ${isLeader ? `
        <form id="soc-party-invite-form" class="soc-card soc-inline-form">
          <input type="text" maxlength="40" placeholder="${esc(t("soc.invitePlayerPh"))}" autocomplete="off">
          <button type="submit" class="btn gold small" ${busy ? "disabled" : ""}>${esc(t("soc.inviteBtn"))}</button>
        </form>
      ` : ""}
    </div>
  `;
}

function renderGuildTab(soc, { guildList, guildListLoaded, guildSearchQuery, guildSubTab, busy }) {
  const guild = soc.guild;

  if (!guild) {
    const invitesHtml = (soc.guildInvites || []).map((inv) => `
      <div class="soc-row">
        <div class="soc-row-main">
          <b>🏰 [${esc(inv.guildTag)}] ${esc(inv.guildName)}</b>
          <small>${esc(t("soc.invitedBy", { name: inv.byName }))}</small>
        </div>
        <div class="soc-row-acts">
          <button type="button" class="btn ok small" data-gi-accept="${esc(inv.guildId)}" ${busy ? "disabled" : ""}>${esc(t("soc.accept"))}</button>
          <button type="button" class="btn alt small" data-gi-decline="${esc(inv.guildId)}" ${busy ? "disabled" : ""}>${esc(t("soc.decline"))}</button>
        </div>
      </div>
    `).join("");

    const dirHtml = !guildListLoaded
      ? `<p class="soc-empty">${esc(t("loading"))}</p>`
      : guildList.length === 0
        ? `<p class="soc-empty">${esc(t("soc.noGuildsFound"))}</p>`
        : guildList.map((g) => `
          <div class="soc-row">
            <div class="soc-row-main">
              <b>[${esc(g.tag)}] ${esc(g.name)} · Nv.${fmtNum(g.level)}</b>
              <small>${fmtNum(g.membersCount)}/${fmtNum(g.maxMembers)} ${esc(t("soc.membersWord"))} · ${esc(g.description || t("soc.noGuildDesc"))}</small>
            </div>
            <div class="soc-row-acts">
              <button type="button" class="btn gold small" data-guild-join="${esc(g.id)}" ${busy || g.membersCount >= g.maxMembers ? "disabled" : ""}>${esc(t("soc.joinGuild"))}</button>
            </div>
          </div>
        `).join("");

    const silverBal = bal("silver");
    const canAffordGuild = silverBal >= GUILD_CREATION_COST_SILVER;

    return `
      <div class="soc-stack">
        ${invitesHtml ? `<div class="soc-card"><h4>📨 ${esc(t("soc.guildInvites"))}</h4>${invitesHtml}</div>` : ""}
        <form id="soc-guild-create-form" class="soc-card soc-guild-form">
          <div class="soc-card-head">
            <h4>🏰 ${esc(t("soc.createGuild"))}</h4>
            <span class="ws-status-tag ${canAffordGuild ? "ready" : "claimed"}">${curIcon("silver")} ${fmtNum(GUILD_CREATION_COST_SILVER)}</span>
          </div>
          <div class="soc-form-grid">
            <input name="guildName" type="text" maxlength="24" placeholder="${esc(t("soc.guildNamePh"))}" required>
            <input name="tag" type="text" maxlength="5" placeholder="${esc(t("soc.guildTagPh"))}" required>
          </div>
          <input name="description" type="text" maxlength="140" placeholder="${esc(t("soc.guildDescPh"))}">
          <div class="soc-card-head" style="margin-top:2px;">
            <small class="soc-muted">${esc(t("soc.createGuildCostHint", { n: GUILD_CREATION_COST_SILVER, bal: fmtNum(silverBal) }))}</small>
            <button type="submit" class="btn gold small" ${busy || !canAffordGuild ? "disabled" : ""}>${esc(t("soc.createGuildBtn", { n: GUILD_CREATION_COST_SILVER }))}</button>
          </div>
        </form>
        <div class="soc-card">
          <h4>🔎 ${esc(t("soc.browseGuilds"))}</h4>
          <form id="soc-guild-search-form" class="soc-inline-form">
            <input type="text" maxlength="24" value="${esc(guildSearchQuery)}" placeholder="${esc(t("soc.searchGuildPh"))}">
            <button type="submit" class="btn alt small">${esc(t("soc.searchBtn"))}</button>
          </form>
          <div class="soc-list-scroll">${dirHtml}</div>
        </div>
      </div>
    `;
  }

  const myMember = (guild.members || []).find((m) => m.uid === soc.uid);
  const myRole = myMember?.role || "member";
  const isLeader = myRole === "leader";
  const canInvite = myRole === "leader" || myRole === "officer";

  let subBody = "";
  if (guildSubTab === "members") {
    const mHtml = (guild.members || []).map((m) => {
      const roleIcon = m.role === "leader" ? "👑" : m.role === "officer" ? "⭐" : "🛡️";
      const roleLbl = t(`soc.role.${m.role}`);
      const canKick = (isLeader && m.uid !== soc.uid) || (myRole === "officer" && m.role === "member");
      return `
        <div class="soc-row">
          <div class="soc-row-main">
            <b>${roleIcon} ${esc(m.name)}</b>
            <small>${esc(roleLbl)} · ${esc(t("soc.contribLabel"))}: ${fmtNum(m.contribution || 0)} 🥉</small>
          </div>
          <div class="soc-row-acts">
            ${isLeader && m.uid !== soc.uid ? `
              <button type="button" class="btn alt small" data-guild-uid="${esc(m.uid)}" data-guild-role="${m.role === "officer" ? "member" : "officer"}" ${busy ? "disabled" : ""}>
                ${esc(m.role === "officer" ? t("soc.demote") : t("soc.promote"))}
              </button>
            ` : ""}
            ${canKick ? `<button type="button" class="btn bad small" data-guild-kick="${esc(m.uid)}" ${busy ? "disabled" : ""}>${esc(t("soc.kick"))}</button>` : ""}
          </div>
        </div>
      `;
    }).join("");

    subBody = `
      ${canInvite ? `
        <form id="soc-guild-invite-form" class="soc-inline-form" style="margin-bottom:8px;">
          <input type="text" maxlength="40" placeholder="${esc(t("soc.invitePlayerPh"))}" autocomplete="off">
          <button type="submit" class="btn gold small" ${busy ? "disabled" : ""}>${esc(t("soc.inviteBtn"))}</button>
        </form>
      ` : ""}
      <div class="soc-list-scroll">${mHtml}</div>
    `;
  } else if (guildSubTab === "chat") {
    const chatHtml = (guild.chat || []).length === 0
      ? `<p class="soc-empty">${esc(t("soc.guildChatEmpty"))}</p>`
      : guild.chat.map((msg) => `
        <div class="soc-chat-msg ${msg.uid === "system" ? "sys" : ""}">
          <b>${esc(msg.name)}:</b> <span>${esc(msg.text)}</span>
        </div>
      `).join("");
    subBody = `
      <div class="soc-chat-box">${chatHtml}</div>
      <form id="soc-guild-chat-form" class="soc-inline-form" style="margin-top:8px;">
        <input type="text" maxlength="160" placeholder="${esc(t("soc.guildChatPh"))}" autocomplete="off">
        <button type="submit" class="btn gold small" ${busy ? "disabled" : ""}>➤</button>
      </form>
    `;
  } else {
    subBody = `
      <div class="soc-treasury-box">
        <div class="ws-kv"><span>${esc(t("soc.guildTreasury"))}</span><b>${curIcon("bronze")} ${fmtNum(guild.treasuryBronze || 0)}</b></div>
        <div class="ws-kv"><span>${esc(t("soc.guildLevelXp"))}</span><b>Nv.${fmtNum(guild.level)} (${fmtNum(guild.xp)} XP)</b></div>
        <p class="soc-muted">${esc(t("soc.guildDonateHint"))}</p>
        <div class="soc-donate-presets">
          <button type="button" class="btn alt small" data-guild-donate-preset="25" ${busy ? "disabled" : ""}>+25 🥉</button>
          <button type="button" class="btn alt small" data-guild-donate-preset="100" ${busy ? "disabled" : ""}>+100 🥉</button>
          <button type="button" class="btn alt small" data-guild-donate-preset="250" ${busy ? "disabled" : ""}>+250 🥉</button>
        </div>
        <form id="soc-guild-donate-form" class="soc-inline-form">
          <input type="number" min="1" max="100000" placeholder="${esc(t("soc.donateAmountPh"))}">
          <button type="submit" class="btn gold small" ${busy ? "disabled" : ""}>${esc(t("soc.donateBtn"))}</button>
        </form>
      </div>
    `;
  }

  return `
    <div class="soc-stack">
      <div class="soc-card soc-guild-banner">
        <div class="soc-card-head">
          <div>
            <h4>🏰 [${esc(guild.tag)}] ${esc(guild.name)} · Nv.${fmtNum(guild.level)}</h4>
            <small class="soc-muted">${fmtNum(guild.membersCount)}/${fmtNum(guild.maxMembers)} ${esc(t("soc.membersWord"))} · ${fmtNum(guild.xp)} XP · ${curIcon("bronze")} ${fmtNum(guild.treasuryBronze)}</small>
          </div>
          <button type="button" id="soc-guild-leave" class="btn bad small" ${busy ? "disabled" : ""}>${esc(t("soc.leaveGuild"))}</button>
        </div>
        ${guild.description ? `<p class="soc-muted" style="margin:4px 0 0;">${esc(guild.description)}</p>` : ""}
      </div>
      <div class="tabs soc-subtabs">
        <button type="button" class="${guildSubTab === "members" ? "on" : ""}" data-g-sub="members">👥 ${esc(t("soc.gSubMembers"))}</button>
        <button type="button" class="${guildSubTab === "chat" ? "on" : ""}" data-g-sub="chat">💬 ${esc(t("soc.gSubChat"))}</button>
        <button type="button" class="${guildSubTab === "treasury" ? "on" : ""}" data-g-sub="treasury">🏦 ${esc(t("soc.gSubTreasury"))}</button>
      </div>
      <div class="soc-card">${subBody}</div>
    </div>
  `;
}

function renderReferralTab(soc, busy) {
  const ref = soc.referral || {};
  const origin = typeof window !== "undefined" && window.location ? window.location.origin : "https://kwanza.live";
  const inviteUrl = `${origin}/?ref=${encodeURIComponent(ref.code || "")}`;

  const milestonesHtml = (ref.milestones || []).map((m) => `
    <div class="soc-row">
      <div class="soc-row-main">
        <b>🎯 ${fmtNum(m.count)} ${esc(t("soc.referredWord"))}</b>
        <small>${curIcon("bronze")} +${fmtNum(m.bronze)} · ${curIcon("pp")} +${fmtNum(m.pp)} PP</small>
      </div>
      <div class="soc-row-acts">
        ${m.claimed
          ? `<span class="ws-status-tag claimed">✅ ${esc(t("mis.claimed"))}</span>`
          : m.unlocked
            ? `<button type="button" class="btn ok small" data-ref-milestone="${esc(m.id)}" ${busy ? "disabled" : ""}>${esc(t("mis.claim"))}</button>`
            : `<span class="mis-prog-tag">${fmtNum(ref.referredCount || 0)}/${fmtNum(m.count)}</span>`
        }
      </div>
    </div>
  `).join("");

  const referredHtml = (ref.referredList || []).length === 0
    ? `<p class="soc-empty">${esc(t("soc.refEmpty"))}</p>`
    : ref.referredList.map((u) => `
      <div class="soc-row">
        <div class="soc-row-main">
          <b>👤 ${esc(u.name)}</b>
          <small>⏱️ +${fmtNum(u.bonusShiftPP || 0)} PP (30m) · ☀️ +${fmtNum(u.bonusDailyPP || 0)} PP (Diária)</small>
        </div>
      </div>
    `).join("");

  const logHtml = (ref.earningsLog || []).slice(0, 8).map((l) => `
    <div class="soc-log-row">
      <span>${l.poolType === "shift" ? "⏱️ 30m" : "☀️ Diária"} · <b>${esc(l.fromName)}</b> (${fmtNum(l.sourceAmount)} PP)</span>
      <b class="ok">+${fmtNum(l.bonusPP)} PP (10%)</b>
    </div>
  `).join("");

  return `
    <div class="soc-stack">
      <div class="soc-card soc-ref-hero">
        <h4>🔗 ${esc(t("soc.refHeroTitle"))}</h4>
        <p class="soc-muted">${esc(t("soc.refHeroDesc"))}</p>
        <div class="soc-copy-row">
          <input type="text" readonly value="${esc(inviteUrl)}">
          <button type="button" id="soc-ref-copy-link" class="btn gold small" data-link="${esc(inviteUrl)}">${esc(t("soc.copyLink"))}</button>
        </div>
        <div class="soc-code-bar">
          <span>${esc(t("soc.yourCode"))}: <b>${esc(ref.code || "---")}</b></span>
          <button type="button" id="soc-ref-copy-code" class="btn alt small" data-code="${esc(ref.code || "")}">${esc(t("soc.copyCode"))}</button>
        </div>
      </div>

      <div class="soc-grid-2">
        <div class="soc-card">
          <h4>⚡ ${esc(t("soc.refStatsTitle"))}</h4>
          <div class="ws-kv"><span>${esc(t("soc.referredCountLbl"))}</span><b>${fmtNum(ref.referredCount || 0)}</b></div>
          <div class="ws-kv"><span>⏱️ ${esc(t("soc.bonusShiftLbl"))}</span><b class="ok">+${fmtNum(ref.bonusShiftPP || 0)} PP</b></div>
          <div class="ws-kv"><span>☀️ ${esc(t("soc.bonusDailyLbl"))}</span><b class="ok">+${fmtNum(ref.bonusDailyPP || 0)} PP</b></div>
          <small class="soc-muted">${esc(t("soc.refCarryHint", { s: ref.pendingShiftRem || 0, d: ref.pendingDailyRem || 0 }))}</small>
        </div>

        <div class="soc-card">
          <h4>🎁 ${esc(t("soc.invitedByBoxTitle"))}</h4>
          ${ref.referrerUid ? `
            <p style="margin:0; font-size:13px;">${esc(t("soc.boundTo", { name: ref.referrerName || "Jogador" }))}</p>
            ${ref.welcomeBonusClaimed
              ? `<span class="ws-status-tag claimed">✅ ${esc(t("soc.welcomeClaimed"))}</span>`
              : `<button type="button" id="soc-ref-claim-welcome" class="btn ok small" ${busy ? "disabled" : ""}>🎁 ${esc(t("soc.claimWelcome"))}</button>`
            }
          ` : `
            <form id="soc-ref-bind-form" class="soc-inline-form">
              <input type="text" maxlength="16" placeholder="${esc(t("soc.enterCodePh"))}" autocomplete="off">
              <button type="submit" class="btn gold small" ${busy ? "disabled" : ""}>${esc(t("soc.bindBtn"))}</button>
            </form>
            <small class="soc-muted">${esc(t("soc.welcomeHint"))}</small>
          `}
        </div>
      </div>

      <div class="soc-card">
        <h4>🏆 ${esc(t("soc.refMilestones"))}</h4>
        ${milestonesHtml}
      </div>

      <div class="soc-card">
        <h4>👥 ${esc(t("soc.refListTitle"))}</h4>
        ${referredHtml}
      </div>

      ${logHtml ? `<div class="soc-card"><h4>📈 ${esc(t("soc.refLogsTitle"))}</h4>${logHtml}</div>` : ""}
    </div>
  `;
}
