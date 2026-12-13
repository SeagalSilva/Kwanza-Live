// Client-side synchronization & actions for Friends, Party, Guild, Referrals, and Missions.
import { S } from "../state.js";
import { emit } from "../bus.js";
import { t } from "../i18n.js";
import { toast } from "../ui/toast.js";
import { commit, savePath } from "./db.js";
import { increment } from "../firebase.js";
import { grantSkillXp } from "./skills.js";
import { playEnterBuilding } from "./audio.js";
import { checkAndTriggerFriendRequestNotifications } from "./notifications.js";

export const GUILD_CREATION_COST_SILVER = 50;
const PENDING_REF_KEY = "kwanza_pending_ref";
let pollTimer = null;
let syncInFlight = false;

export function captureReferralFromUrl() {
  if (typeof window === "undefined" || !window.location) return null;
  try {
    const url = new URL(window.location.href);
    const code = (url.searchParams.get("ref") || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (code && code.length >= 4 && code.length <= 20) {
      try { localStorage.setItem(PENDING_REF_KEY, code); } catch (_) {}
      url.searchParams.delete("ref");
      if (window.history && typeof window.history.replaceState === "function") {
        window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
      }
      return code;
    }
  } catch (_) {}
  return null;
}

export function getPendingReferralCode() {
  try {
    return localStorage.getItem(PENDING_REF_KEY) || "";
  } catch (_) {
    return "";
  }
}

function clearPendingReferralCode() {
  try {
    localStorage.removeItem(PENDING_REF_KEY);
  } catch (_) {}
}

function userName() {
  return S.profile?.username || S.user?.displayName || "Jogador";
}

function applySocialPayload(social) {
  if (!social || typeof social !== "object") return null;
  const hadPrevious = Boolean(S.social);
  S.social = social;
  emit("socialUpdated", social);
  checkAndTriggerFriendRequestNotifications(social, { skipToast: !hadPrevious });
  return social;
}

function applyMissionsPayload(missions) {
  if (!missions || typeof missions !== "object") return null;
  S.missions = missions;
  emit("missionsUpdated", missions);
  return missions;
}

export function getSocialState() {
  return S.social || null;
}

export function getMissionsSnapshot() {
  return S.missions || null;
}

export function getClaimableMissionsCount() {
  return Number(S.missions?.claimableCount) || 0;
}

export function getPendingFriendRequestsCount() {
  return Array.isArray(S.social?.friendReqIn) ? S.social.friendReqIn.length : 0;
}

export function getPendingSocialInvitesCount() {
  const f = getPendingFriendRequestsCount();
  const p = Array.isArray(S.social?.partyInvites) ? S.social.partyInvites.length : 0;
  const g = Array.isArray(S.social?.guildInvites) ? S.social.guildInvites.length : 0;
  return f + p + g;
}

async function postJson(url, payload) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      uid: S.uid,
      name: userName(),
      ...(payload || {})
    })
  });
  const data = await res.json().catch(() => ({ ok: false, error: t("msg.error") }));
  return { ok: res.ok && data.ok !== false, status: res.status, data };
}

export async function refreshSocialState() {
  if (!S.uid) return null;
  try {
    const q = new URLSearchParams({ uid: S.uid, name: userName() });
    const res = await fetch(`/api/social/state?${q.toString()}`);
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.social) return applySocialPayload(data.social);
  } catch (_) {}
  return null;
}

export async function refreshMissionsState() {
  if (!S.uid) return null;
  try {
    const q = new URLSearchParams({ uid: S.uid });
    const res = await fetch(`/api/missions/state?${q.toString()}`);
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.missions) return applyMissionsPayload(data.missions);
  } catch (_) {}
  return null;
}

export async function refreshAllSocialAndMissions() {
  if (!S.uid || syncInFlight) return;
  syncInFlight = true;
  try {
    await Promise.all([refreshSocialState(), refreshMissionsState()]);
    await maybeAutoBindPendingReferral();
  } finally {
    syncInFlight = false;
  }
}

async function maybeAutoBindPendingReferral() {
  if (!S.uid) return;
  const pending = getPendingReferralCode();
  if (!pending) return;
  if (S.social?.referral?.referrerUid) {
    clearPendingReferralCode();
    return;
  }
  const { ok, data } = await postJson("/api/social/referral/bind", { code: pending });
  if (ok) {
    clearPendingReferralCode();
    if (data.social) applySocialPayload(data.social);
    toast(t("soc.refAutoBound", { name: data.referrerName || "Jogador" }), "good", 4500);
    refreshMissionsState().catch(() => {});
  } else if (data?.error) {
    clearPendingReferralCode();
  }
}

export function startSocialSync() {
  stopSocialSync();
  if (!S.uid) return;
  refreshAllSocialAndMissions().catch(() => {});
  pollTimer = setInterval(() => {
    if (S.uid) refreshAllSocialAndMissions().catch(() => {});
  }, 20000);
}

export function stopSocialSync() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

async function grantLocalRewardToWalletAndXp(reward = {}, firebaseSynced = false) {
  if (!S.uid || !reward) return;
  const bronze = Math.max(0, Math.floor(Number(reward.bronze) || 0));
  const pp = Math.max(0, Math.floor(Number(reward.pp) || 0));
  const xp = Math.max(0, Math.floor(Number(reward.xp) || 0));

  if (!firebaseSynced && (bronze > 0 || pp > 0)) {
    const updates = {};
    if (bronze > 0) updates[savePath(S.uid, "wallet/bronze")] = increment(bronze);
    if (pp > 0) updates[savePath(S.uid, "wallet/pp")] = increment(pp);
    try { await commit(updates); } catch (_) {}
  }

  if (bronze > 0) emit("coinsReceived", { bronze });
  if (pp > 0) emit("ppReceived", { pp });
  if (xp > 0) {
    await grantSkillXp(xp).catch(() => {});
  }
}

// ── Friends API ───────────────────────────────────────────────
export async function sendFriendRequest(target, opts = {}) {
  const { ok, data } = await postJson("/api/social/friend/request", {
    target,
    targetUid: opts.targetUid,
    targetName: opts.targetName
  });
  if (data.social) applySocialPayload(data.social);
  if (ok) {
    toast(t("soc.friendReqSent"), "good");
  } else {
    toast(data.error || t("msg.error"), "bad");
  }
  return { ok, data };
}

export async function respondFriendRequest(fromUid, accept) {
  const { ok, data } = await postJson("/api/social/friend/respond", { fromUid, accept: !!accept });
  if (data.social) applySocialPayload(data.social);
  if (ok) {
    toast(accept ? t("soc.friendAccepted") : t("soc.friendDeclined"), accept ? "good" : "info");
    if (accept) refreshMissionsState().catch(() => {});
  } else {
    toast(data.error || t("msg.error"), "bad");
  }
  return ok;
}

export async function cancelFriendRequest(targetUid) {
  const { ok, data } = await postJson("/api/social/friend/cancel", { targetUid });
  if (data.social) applySocialPayload(data.social);
  if (ok) toast(t("soc.requestCanceled"), "info");
  return ok;
}

export async function removeFriendByUid(friendUid) {
  const { ok, data } = await postJson("/api/social/friend/remove", { friendUid });
  if (data.social) applySocialPayload(data.social);
  if (ok) toast(t("soc.friendRemoved"), "info");
  else toast(data.error || t("msg.error"), "bad");
  return ok;
}

// ── Party API ─────────────────────────────────────────────────
export async function createSocialParty() {
  const { ok, data } = await postJson("/api/social/party/create", {});
  if (data.social) applySocialPayload(data.social);
  if (ok) {
    playEnterBuilding();
    toast(t("soc.partyCreated"), "good");
    refreshMissionsState().catch(() => {});
  } else {
    toast(data.error || t("msg.error"), "bad");
  }
  return ok;
}

export async function invitePlayerToParty(target, opts = {}) {
  const { ok, data } = await postJson("/api/social/party/invite", {
    target,
    targetUid: opts.targetUid,
    targetName: opts.targetName
  });
  if (data.social) applySocialPayload(data.social);
  if (ok) toast(t("soc.partyInvited"), "good");
  else toast(data.error || t("msg.error"), "bad");
  return ok;
}

export async function respondPartyInvite(partyId, accept) {
  const { ok, data } = await postJson("/api/social/party/respond", { partyId, accept: !!accept });
  if (data.social) applySocialPayload(data.social);
  if (ok) {
    if (accept) {
      playEnterBuilding();
      toast(t("soc.partyJoined"), "good");
      refreshMissionsState().catch(() => {});
    } else {
      toast(t("soc.inviteDeclined"), "info");
    }
  } else {
    toast(data.error || t("msg.error"), "bad");
  }
  return ok;
}

export async function leaveSocialParty() {
  const { ok, data } = await postJson("/api/social/party/leave", {});
  if (data.social) applySocialPayload(data.social);
  if (ok) toast(t("soc.partyLeft"), "info");
  else toast(data.error || t("msg.error"), "bad");
  return ok;
}

export async function kickSocialPartyMember(targetUid) {
  const { ok, data } = await postJson("/api/social/party/kick", { targetUid });
  if (data.social) applySocialPayload(data.social);
  if (ok) toast(t("soc.memberRemoved"), "info");
  else toast(data.error || t("msg.error"), "bad");
  return ok;
}

// ── Guild API ─────────────────────────────────────────────────
export async function searchGuilds(q = "") {
  try {
    const res = await fetch(`/api/social/guild/list?q=${encodeURIComponent(q)}`);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data.guilds) ? data.guilds : [];
  } catch (_) {
    return [];
  }
}

export async function createSocialGuild({ guildName, tag, description }) {
  if ((S.save?.wallet?.silver || 0) < GUILD_CREATION_COST_SILVER) {
    toast(t("soc.notEnoughSilverGuild", { n: GUILD_CREATION_COST_SILVER }), "bad");
    return false;
  }
  const { ok, data } = await postJson("/api/social/guild/create", { guildName, tag, description });
  if (data.social) applySocialPayload(data.social);
  if (ok) {
    if (!data.walletDeducted && S.uid) {
      try {
        await commit({ [savePath(S.uid, "wallet/silver")]: increment(-GUILD_CREATION_COST_SILVER) });
      } catch (_) {}
    }
    playEnterBuilding();
    toast(t("soc.guildCreated"), "good");
    refreshMissionsState().catch(() => {});
  } else {
    toast(data.error || t("msg.error"), "bad");
  }
  return ok;
}

export async function joinSocialGuild(guildId) {
  const { ok, data } = await postJson("/api/social/guild/join", { guildId });
  if (data.social) applySocialPayload(data.social);
  if (ok) {
    playEnterBuilding();
    toast(t("soc.guildJoined"), "good");
    refreshMissionsState().catch(() => {});
  } else {
    toast(data.error || t("msg.error"), "bad");
  }
  return ok;
}

export async function invitePlayerToGuild(target, opts = {}) {
  const { ok, data } = await postJson("/api/social/guild/invite", {
    target,
    targetUid: opts.targetUid,
    targetName: opts.targetName
  });
  if (data.social) applySocialPayload(data.social);
  if (ok) toast(t("soc.guildInvited"), "good");
  else toast(data.error || t("msg.error"), "bad");
  return ok;
}

export async function respondGuildInvite(guildId, accept) {
  const { ok, data } = await postJson("/api/social/guild/respond", { guildId, accept: !!accept });
  if (data.social) applySocialPayload(data.social);
  if (ok) {
    if (accept) {
      playEnterBuilding();
      toast(t("soc.guildJoined"), "good");
      refreshMissionsState().catch(() => {});
    } else {
      toast(t("soc.inviteDeclined"), "info");
    }
  } else {
    toast(data.error || t("msg.error"), "bad");
  }
  return ok;
}

export async function leaveSocialGuild() {
  const { ok, data } = await postJson("/api/social/guild/leave", {});
  if (data.social) applySocialPayload(data.social);
  if (ok) toast(t("soc.guildLeft"), "info");
  else toast(data.error || t("msg.error"), "bad");
  return ok;
}

export async function setGuildRole(targetUid, role) {
  const { ok, data } = await postJson("/api/social/guild/role", { targetUid, role });
  if (data.social) applySocialPayload(data.social);
  if (ok) toast(t("soc.roleUpdated"), "good");
  else toast(data.error || t("msg.error"), "bad");
  return ok;
}

export async function kickGuildMemberByUid(targetUid) {
  const { ok, data } = await postJson("/api/social/guild/kick", { targetUid });
  if (data.social) applySocialPayload(data.social);
  if (ok) toast(t("soc.memberRemoved"), "info");
  else toast(data.error || t("msg.error"), "bad");
  return ok;
}

export async function sendGuildChatMessage(text) {
  const { ok, data } = await postJson("/api/social/guild/chat", { text });
  if (data.social) applySocialPayload(data.social);
  if (!ok) toast(data.error || t("msg.error"), "bad");
  return ok;
}

export async function donateBronzeToGuild(amount) {
  const amt = Math.floor(Number(amount) || 0);
  if (amt <= 0) return false;
  if ((S.save?.wallet?.bronze || 0) < amt) {
    toast(t("soc.notEnoughBronze"), "bad");
    return false;
  }
  const { ok, data } = await postJson("/api/social/guild/donate", { amount: amt });
  if (data.social) applySocialPayload(data.social);
  if (ok) {
    if (!data.walletDeducted && S.uid) {
      try {
        await commit({ [savePath(S.uid, "wallet/bronze")]: increment(-amt) });
      } catch (_) {}
    }
    playEnterBuilding();
    toast(t("soc.guildDonated", { n: amt }), "good");
  } else {
    toast(data.error || t("msg.error"), "bad");
  }
  return ok;
}

// ── Referrals API ─────────────────────────────────────────────
export async function bindReferralCode(code) {
  const { ok, data } = await postJson("/api/social/referral/bind", { code });
  if (data.social) applySocialPayload(data.social);
  if (ok) {
    clearPendingReferralCode();
    toast(t("soc.refAutoBound", { name: data.referrerName || "Jogador" }), "good", 4500);
    refreshMissionsState().catch(() => {});
  } else {
    toast(data.error || t("msg.error"), "bad");
  }
  return ok;
}

export async function claimReferralMilestoneReward(milestoneId) {
  const { ok, data } = await postJson("/api/social/referral/claim-milestone", { milestoneId });
  if (data.social) applySocialPayload(data.social);
  if (ok) {
    await grantLocalRewardToWalletAndXp(data.reward, data.firebaseSynced);
    toast(t("soc.rewardClaimed"), "good");
  } else {
    toast(data.error || t("msg.error"), "bad");
  }
  return ok;
}

export async function claimReferralWelcome() {
  const { ok, data } = await postJson("/api/social/referral/claim-welcome", {});
  if (data.social) applySocialPayload(data.social);
  if (ok) {
    await grantLocalRewardToWalletAndXp(data.reward, data.firebaseSynced);
    toast(t("soc.rewardClaimed"), "good");
  } else {
    toast(data.error || t("msg.error"), "bad");
  }
  return ok;
}

// ── Missions API ──────────────────────────────────────────────
export async function reportMissionEvent(metric, delta = 1) {
  if (!S.uid || !metric) return;
  try {
    const { ok, data } = await postJson("/api/missions/event", { metric, delta });
    if (ok && data.missions) applyMissionsPayload(data.missions);
  } catch (_) {}
}

export async function claimMissionById(missionId) {
  const { ok, data } = await postJson("/api/missions/claim", { missionId });
  if (data.missions) applyMissionsPayload(data.missions);
  if (ok) {
    await grantLocalRewardToWalletAndXp(data.reward, data.firebaseSynced);
    toast(t("mis.claimedToast"), "good");
  } else {
    toast(data.error || t("msg.error"), "bad");
  }
  return ok;
}
