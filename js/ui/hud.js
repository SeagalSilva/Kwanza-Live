// Always-on heads-up display: character portrait, wallet, seed hotbar, UTC clock, sound toggle, coin FX, buttons.
import { S, now, inv, bal, selectSeed, getLocalEquippedGear, isTutorialDone } from "../state.js";
import { ENERGY_REGEN_INTERVAL_MS } from "../config.js";
import { on, emit } from "../bus.js";
import { t, fmtNum } from "../i18n.js";
import { $, esc, isTouch } from "../utils.js";
import { CROPS, CROP_IDS } from "../data/crops.js";
import { ALL_CURRENCIES, curIcon } from "../data/currencies.js";
import { seedId, itemIcon } from "../data/items.js";
import { svgUiIcon } from "../data/icons.js";
import { sanitizeLook } from "../data/character.js";
import { drawCharacter } from "../world/character.js";
import { initAudio, isMuted, toggleMute, playCoin, playPoolPoints } from "../systems/audio.js";
import { commit, savePath } from "../systems/db.js";
import { openInventory } from "./modals/inventory.js";
import { openWallet } from "./modals/wallet.js";
import { openPostOffice } from "./modals/postOffice.js";
import { openSkillTreeModal } from "./modals/skills.js";
import { openProfileModal } from "./modals/profile.js";
import { openRewardsModal } from "./modals/rewards.js";
import { getMailState } from "../systems/mail.js";
import { getClaimableRewardsCount } from "../systems/rewards.js";
import { registerSpeechBubble } from "../systems/chat.js";
import { me } from "../world/player.js";
import { triggerPlayerAction } from "../world/actionFx.js";
import { initChatUI } from "./chat.js";
import { startTutorial } from "./tutorial.js";
import { openGuideModal } from "./modals/guide.js";
import { openOnlinePlayersModal } from "./modals/onlinePlayers.js";
import { openMissionsModal } from "./modals/missions.js";
import { openSocialModal } from "./modals/social.js";
import { getClaimableMissionsCount, getPendingSocialInvitesCount } from "../systems/social.js";

let lastLabel = null;
let utcTimer = null;

function formatUtcClock() {
  const d = new Date(now());
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const ss = String(d.getUTCSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss} UTC`;
}

function setBtnIcon(sel, svg) {
  const btn = $(sel);
  if (!btn) return;
  const icoSlot = btn.querySelector(".hud-hub-opt-ico, .hud-btn-ico");
  if (icoSlot) {
    icoSlot.innerHTML = svg;
    return;
  }
  const dot = btn.querySelector(".hud-mail-dot, .hud-skills-dot, .hud-rewards-dot, .hud-hub-dot");
  btn.innerHTML = `<span class="hud-btn-ico">${svg}</span>`;
  if (dot) btn.appendChild(dot);
}

function closeAllHudHubs(exceptHub = null) {
  document.querySelectorAll("#hud-side .hud-hub").forEach((hub) => {
    const keep = exceptHub && hub === exceptHub;
    const isOpen = keep ? hub.classList.contains("open") : false;
    if (!keep) hub.classList.remove("open");
    const trigger = hub.querySelector(".hud-hub-btn");
    const menu = hub.querySelector(".hud-hub-menu");
    if (trigger) trigger.setAttribute("aria-expanded", isOpen ? "true" : "false");
    if (menu) menu.setAttribute("aria-hidden", isOpen ? "false" : "true");
  });
}

function updateUtcClock() {
  const el = $("#hud-utc");
  if (!el) return;
  if (!el.dataset.clockReady) {
    el.dataset.clockReady = "1";
    el.innerHTML = `${svgUiIcon("clock")}<span id="hud-utc-text"></span>`;
  }
  const span = el.querySelector("#hud-utc-text");
  if (span) span.textContent = formatUtcClock();
  el.title = t("hud.utcNote");
}

function updateSoundButton() {
  const muted = isMuted();
  setBtnIcon("#btn-sound", svgUiIcon(muted ? "sound_off" : "sound_on"));
  const stateTag = $("#hud-sound-state");
  if (stateTag) {
    stateTag.textContent = muted ? t("hud.soundOff") : t("hud.soundOn");
    stateTag.classList.toggle("off", muted);
  }
}

function pulseWalletCard() {
  const card = $(".hud-me");
  if (!card) return;
  card.classList.remove("wallet-pop");
  void card.offsetWidth;
  card.classList.add("wallet-pop");
}

function animateCoinsReceived({ bronze = 0, silver = 0, gold = 0 }, { suppressCenterBadge = false } = {}) {
  const layer = $("#coin-fx-layer");
  const wallet = $("#hud-wallet");
  if (!layer || !wallet) return;

  pulseWalletCard();

  const wr = wallet.getBoundingClientRect();
  const destX = wr.left + Math.min(wr.width * 0.5, 80);
  const destY = wr.top + wr.height * 0.5;
  const startX = suppressCenterBadge ? destX - 40 : window.innerWidth * 0.5;
  const startY = suppressCenterBadge ? wr.bottom + 54 : window.innerHeight * 0.56;

  // Build list of flying coins proportional to types gained
  const queue = [];
  const pushCoins = (type, amount, maxN) => {
    if (amount <= 0) return;
    const count = Math.min(maxN, Math.max(2, Math.ceil(Math.log10(amount + 1) * 3)));
    for (let i = 0; i < count; i++) queue.push(type);
  };
  pushCoins("gold", gold, 6);
  pushCoins("silver", silver, 6);
  pushCoins("bronze", bronze, suppressCenterBadge ? 5 : 8);

  queue.slice(0, 14).forEach((type, idx) => {
    const coin = document.createElement("div");
    coin.className = `fx-coin ${type}`;
    const sx = startX + (Math.random() - 0.5) * (suppressCenterBadge ? 34 : 90);
    const sy = startY + (Math.random() - 0.5) * (suppressCenterBadge ? 18 : 40);
    coin.style.left = `${sx}px`;
    coin.style.top = `${sy}px`;
    coin.style.setProperty("--bx", `${(Math.random() - 0.5) * 40}px`);
    coin.style.setProperty("--by", `${-16 - Math.random() * 20}px`);
    coin.style.setProperty("--tx", `${destX - sx}px`);
    coin.style.setProperty("--ty", `${destY - sy}px`);
    coin.style.setProperty("--delay", `${idx * 45}ms`);
    coin.style.setProperty("--dur", `${650 + Math.random() * 160}ms`);
    layer.appendChild(coin);
    setTimeout(() => coin.remove(), 1100);
  });

  if (suppressCenterBadge) return;

  // Floating "+N" summary badge (for non-casino rewards like Workstation / Market)
  const parts = [];
  if (gold > 0) parts.push(`+${fmtNum(gold)} 🥇`);
  if (silver > 0) parts.push(`+${fmtNum(silver)} 🥈`);
  if (bronze > 0) parts.push(`+${fmtNum(bronze)} 🥉`);
  if (parts.length) {
    const badge = document.createElement("div");
    badge.className = "fx-gain-badge";
    badge.textContent = parts.join(" · ");
    badge.style.left = `${startX}px`;
    badge.style.top = `${startY - 24}px`;
    layer.appendChild(badge);
    setTimeout(() => badge.remove(), 1300);
  }
}

function animatePpReceived({ pp = 0 }) {
  if (pp <= 0) return;
  const layer = $("#coin-fx-layer");
  const wallet = $("#hud-wallet");
  if (!layer || !wallet) return;

  pulseWalletCard();
  const wr = wallet.getBoundingClientRect();
  const badge = document.createElement("div");
  badge.className = "fx-gain-badge pp";
  badge.textContent = `+${fmtNum(pp)} 🌾`;
  badge.style.left = `${wr.left + Math.max(60, wr.width * 0.5)}px`;
  badge.style.top = `${wr.bottom + 26}px`;
  layer.appendChild(badge);
  setTimeout(() => badge.remove(), 1300);
}

function updatePlayerHubIndicator() {
  const hubDot = $("#hub-player-dot");
  if (!hubDot) return;
  const rewardsCount = getClaimableRewardsCount();
  const missionsCount = getClaimableMissionsCount();
  const skillPts = Number(S.save?.skills?.points) || 0;
  const total = rewardsCount + missionsCount + skillPts;
  hubDot.hidden = total <= 0;
  hubDot.textContent = total > 9 ? "9+" : (total > 0 ? String(total) : "");
}

function updateTutorialButtonVisibility() {
  const tutBtn = $("#btn-tutorial");
  if (tutBtn) tutBtn.hidden = isTutorialDone();
}

export function initHud() {
  initAudio();
  setBtnIcon("#btn-hub-player", svgUiIcon("profile"));
  setBtnIcon("#btn-hub-finance", svgUiIcon("wallet"));
  setBtnIcon("#btn-hub-social", svgUiIcon("chat"));
  setBtnIcon("#btn-hub-help", svgUiIcon("guide"));

  setBtnIcon("#btn-inv", svgUiIcon("inv"));
  setBtnIcon("#btn-rewards", svgUiIcon("rewards"));
  setBtnIcon("#btn-missions", svgUiIcon("missions"));
  setBtnIcon("#btn-skills", svgUiIcon("skills"));
  setBtnIcon("#btn-profile-menu", svgUiIcon("profile"));
  setBtnIcon("#btn-wallet", svgUiIcon("wallet"));
  setBtnIcon("#btn-mail", svgUiIcon("mail"));
  setBtnIcon("#btn-chat", svgUiIcon("chat"));
  setBtnIcon("#btn-friends", svgUiIcon("friends"));
  setBtnIcon("#btn-party", svgUiIcon("party"));
  setBtnIcon("#btn-guild", svgUiIcon("guild"));
  setBtnIcon("#btn-referral", svgUiIcon("referral"));
  setBtnIcon("#btn-online-players", svgUiIcon("profile"));
  setBtnIcon("#btn-tutorial", svgUiIcon("tutorial"));
  setBtnIcon("#btn-guide", svgUiIcon("guide"));
  setBtnIcon("#logoutBtn", svgUiIcon("logout"));

  const hudSide = $("#hud-side");
  if (hudSide) {
    hudSide.querySelectorAll(".hud-hub-btn").forEach((trigger) => {
      trigger.onclick = (e) => {
        e.stopPropagation();
        const hub = trigger.closest(".hud-hub");
        if (!hub) return;
        const nextOpen = !hub.classList.contains("open");
        closeAllHudHubs();
        if (nextOpen) {
          hub.classList.add("open");
          trigger.setAttribute("aria-expanded", "true");
          const menu = hub.querySelector(".hud-hub-menu");
          if (menu) menu.setAttribute("aria-hidden", "false");
        }
      };
    });

    document.addEventListener("pointerdown", (e) => {
      if (!hudSide.contains(e.target)) closeAllHudHubs();
    });
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeAllHudHubs();
    });
  }

  $("#btn-inv").onclick = () => { closeAllHudHubs(); openInventory(); };
  const tutBtn = $("#btn-tutorial");
  if (tutBtn) {
    updateTutorialButtonVisibility();
    tutBtn.onclick = () => { closeAllHudHubs(); startTutorial(); };
  }
  const guideBtn = $("#btn-guide");
  if (guideBtn) guideBtn.onclick = () => { closeAllHudHubs(); openGuideModal("farm"); };
  const rewardsBtn = $("#btn-rewards");
  if (rewardsBtn) rewardsBtn.onclick = () => { closeAllHudHubs(); openRewardsModal("daily"); };
  const missionsBtn = $("#btn-missions");
  if (missionsBtn) missionsBtn.onclick = () => { closeAllHudHubs(); openMissionsModal("daily"); };
  const skillsBtn = $("#btn-skills");
  if (skillsBtn) skillsBtn.onclick = () => { closeAllHudHubs(); openSkillTreeModal(); };
  const profileMenuBtn = $("#btn-profile-menu");
  if (profileMenuBtn) profileMenuBtn.onclick = () => { closeAllHudHubs(); openProfileModal(); };
  $("#btn-wallet").onclick = () => { closeAllHudHubs(); openWallet(); };
  const mailBtn = $("#btn-mail");
  if (mailBtn) mailBtn.onclick = () => { closeAllHudHubs(); openPostOffice(); };
  const onlinePlayersBtn = $("#btn-online-players");
  if (onlinePlayersBtn) onlinePlayersBtn.onclick = () => { closeAllHudHubs(); openOnlinePlayersModal(); };
  const friendsBtn = $("#btn-friends");
  if (friendsBtn) friendsBtn.onclick = () => { closeAllHudHubs(); openSocialModal("friends"); };
  const partyBtn = $("#btn-party");
  if (partyBtn) partyBtn.onclick = () => { closeAllHudHubs(); openSocialModal("party"); };
  const guildBtn = $("#btn-guild");
  if (guildBtn) guildBtn.onclick = () => { closeAllHudHubs(); openSocialModal("guild"); };
  const refBtn = $("#btn-referral");
  if (refBtn) refBtn.onclick = () => { closeAllHudHubs(); openSocialModal("referral"); };
  $("#btn-interact").onclick = () => emit("interact");

  const profileBtn = $("#hud-me-btn");
  if (profileBtn) {
    profileBtn.onclick = () => { closeAllHudHubs(); openProfileModal(); };
    profileBtn.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        closeAllHudHubs();
        openProfileModal();
      }
    };
  }

  const emotesBar = $("#hud-emotes");
  if (emotesBar) {
    const EMOTES = [
      { kind: "wave", emoji: "👋", titleKey: "emote.wave" },
      { kind: "emote", emoji: "😄", titleKey: "emote.happy" },
      { kind: "emote", emoji: "❤️", titleKey: "emote.love" },
      { kind: "emote", emoji: "⚔️", titleKey: "emote.battle" },
      { kind: "emote", emoji: "🎣", titleKey: "emote.fish" }
    ];
    emotesBar.innerHTML = EMOTES.map((em) =>
      `<button class="hud-emote-btn" data-emote-kind="${em.kind}" data-emote-emoji="${em.emoji}" title="${esc(t(em.titleKey))}" type="button">${em.emoji}</button>`
    ).join("");
    emotesBar.onclick = (e) => {
      const btn = e.target.closest("[data-emote-kind]");
      if (!btn) return;
      const kind = btn.dataset.emoteKind;
      const emoji = btn.dataset.emoteEmoji;
      triggerPlayerAction(me, kind, { emoji });
      if (S.uid) registerSpeechBubble(S.uid, emoji, Date.now());
    };
  }

  const soundBtn = $("#btn-sound");
  if (soundBtn) {
    updateSoundButton();
    soundBtn.onclick = () => {
      toggleMute();
      updateSoundButton();
    };
  }

  initChatUI();
  document.body.classList.toggle("is-touch", isTouch);
  if ($("#dpad")) $("#dpad").hidden = true;
  $("#hud-hint").hidden = isTouch;

  const bar = $("#hotbar");
  bar.innerHTML =
    CROP_IDS.map((id, i) =>
      `<button class="slot" data-crop="${id}" type="button">
         <span class="key">${i + 1}</span><span class="ico">${itemIcon(seedId(id))}</span><b class="n"></b>
       </button>`).join("") +
    `<div id="hotbar-empty" class="hotbar-empty" hidden>${esc(t("hud.hotbarEmpty"))}</div>`;

  bar.onclick = (e) => {
    const b = e.target.closest(".slot");
    if (b) selectSeed(b.dataset.crop);
  };

  updateUtcClock();
  if (!utcTimer) utcTimer = setInterval(updateUtcClock, 1000);

  setInterval(() => {
    if (!S.uid || !S.save || !S.save.energy) return;
    const en = S.save.energy;
    const nowMs = Date.now();
    if (en.current >= en.max) {
      en.lastRegen = nowMs;
      return;
    }
    const last = en.lastRegen || nowMs;
    if (nowMs - last >= ENERGY_REGEN_INTERVAL_MS) {
      const gained = Math.max(1, Math.floor((nowMs - last) / ENERGY_REGEN_INTERVAL_MS));
      const nextCurrent = Math.min(en.max, en.current + gained);
      en.current = nextCurrent;
      en.lastRegen = nextCurrent >= en.max ? nowMs : last + gained * ENERGY_REGEN_INTERVAL_MS;
      commit({
        [savePath(S.uid, "energy/current")]: en.current,
        [savePath(S.uid, "energy/lastRegen")]: en.lastRegen
      }).catch(() => {});
      refreshHud();
    }
  }, 5000);

  on("coinsReceived", (coins) => {
    const fromCasino = (S._casinoHudSuppressUntil || 0) > Date.now();
    if (!fromCasino) playCoin();
    animateCoinsReceived(coins, { suppressCenterBadge: fromCasino });
  });
  on("ppReceived", (data) => {
    playPoolPoints();
    animatePpReceived(data);
  });

  on("modal", (open) => { if (open) closeAllHudHubs(); });
  on("save", () => { refreshHud(); updateTutorialButtonVisibility(); });
  on("tutorial:stateChanged", updateTutorialButtonVisibility);
  on("lang", () => { refreshHud(); updateUtcClock(); updateSoundButton(); });
  on("selected", refreshHud);
  on("selectSlot", (i) => selectSeed(CROP_IDS[i]));
  on("mail", updateMailIndicator);
  on("rewardsUpdated", updateRewardsIndicator);
  on("missionsUpdated", updateMissionsIndicator);
  on("socialUpdated", updateSocialIndicator);
  on("notifications:openFriends", () => {
    if (!S.uid) return;
    closeAllHudHubs();
    openSocialModal("friends");
  });
  refreshHud();
  updateMailIndicator();
  updateRewardsIndicator();
  updateMissionsIndicator();
  updateSocialIndicator();

  if (typeof window !== "undefined" && window.location) {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get("open") === "friends") {
        url.searchParams.delete("open");
        if (window.history && typeof window.history.replaceState === "function") {
          window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
        }
        openSocialModal("friends");
      }
    } catch (_) {}
  }
}

function updateMailIndicator(mailState = getMailState()) {
  const count = mailState?.unreadCount || 0;
  const text = count > 9 ? "9+" : (count > 0 ? String(count) : "");
  const dot = $("#mail-unread-dot");
  if (dot) {
    dot.hidden = count <= 0;
    dot.textContent = text;
  }
  const hubDot = $("#hub-finance-dot");
  if (hubDot) {
    hubDot.hidden = count <= 0;
    hubDot.textContent = text;
  }
}

function updateRewardsIndicator(snapshot = null) {
  const dot = $("#rewards-claim-dot");
  const count = snapshot && typeof snapshot.claimableCount === "number"
    ? snapshot.claimableCount
    : getClaimableRewardsCount();
  if (dot) {
    dot.hidden = count <= 0;
    dot.textContent = count > 9 ? "9+" : (count > 0 ? String(count) : "");
  }
  updatePlayerHubIndicator();
}

function updateMissionsIndicator() {
  const dot = $("#missions-claim-dot");
  const count = getClaimableMissionsCount();
  if (dot) {
    dot.hidden = count <= 0;
    dot.textContent = count > 9 ? "9+" : (count > 0 ? String(count) : "");
  }
  updatePlayerHubIndicator();
}

function updateSocialIndicator() {
  const pending = getPendingSocialInvitesCount();
  const fDot = $("#friends-req-dot");
  if (fDot) {
    fDot.hidden = pending <= 0;
    fDot.textContent = pending > 9 ? "9+" : (pending > 0 ? String(pending) : "");
  }
  const socialDot = $("#hub-social-online-dot");
  if (socialDot) {
    const remoteCount = S.players ? Object.keys(S.players).length : 0;
    const total = remoteCount + pending;
    socialDot.hidden = total <= 0;
    socialDot.textContent = total > 0 ? (total > 9 ? "9+" : String(total)) : "";
  }
}

export function refreshHud() {
  if (!S.profile) return;
  $("#hud-name").textContent = S.profile.username;
  const en = S.save.energy || { current: 100, max: 100 };
  $("#hud-wallet").innerHTML =
    ALL_CURRENCIES.map((c) =>
      `<span class="chip" title="${esc(t(`cur.${c}`))}">${curIcon(c)}<b>${fmtNum(bal(c))}</b></span>`).join("") +
    `<span class="chip" title="${esc(t("mines.energyTitle"))}">${svgUiIcon("energy")}<b>${en.current}/${en.max}</b></span>`;

  let availableCount = 0;
  document.querySelectorAll("#hotbar .slot").forEach((el) => {
    const id = el.dataset.crop;
    const n = inv(seedId(id));
    if (n > 0) availableCount++;
    el.querySelector(".n").textContent = n > 0 ? fmtNum(n) : "";
    el.classList.toggle("on", S.selectedSeed === id);
    el.classList.toggle("empty", n < 1);
    el.style.display = n < 1 ? "none" : "";
    el.title = t("hud.seedSlot", { crop: t(`crop.${id}`) });
  });

  const emptyEl = $("#hotbar-empty");
  if (emptyEl) {
    emptyEl.textContent = t("hud.hotbarEmpty");
    emptyEl.hidden = availableCount > 0;
  }

  const ptsDot = $("#skills-pts-dot");
  if (ptsDot) {
    const pts = Number(S.save?.skills?.points) || 0;
    ptsDot.hidden = pts < 1;
    ptsDot.textContent = pts > 9 ? "9+" : (pts > 0 ? String(pts) : "");
  }
  const onlineDot = $("#online-players-count-dot");
  if (onlineDot) {
    const count = 1 + (S.players ? Object.keys(S.players).length : 0);
    onlineDot.textContent = count > 99 ? "99+" : String(count);
  }
  updateSocialIndicator();
  updatePlayerHubIndicator();
}

/** Contextual action label on the interact button (null hides it). */
export function setInteractLabel(text) {
  if (text === lastLabel) return;
  lastLabel = text;
  const b = $("#btn-interact");
  b.hidden = !text;
  b.textContent = text || "";
}
export const resetInteractLabel = () => { lastLabel = undefined; };

/** Draw the character portrait in the HUD (called a few times per second). */
export function drawPortrait(time) {
  if (!S.profile) return;
  const c = $("#hud-portrait");
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, c.width, c.height);
  drawCharacter(ctx, c.width / 2, c.height - 8, sanitizeLook(S.profile.look), {
    dir: "down",
    phase: time * 2,
    scale: 2.4,
    equipped: getLocalEquippedGear()
  });
}
