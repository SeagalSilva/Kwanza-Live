// API routes for Friends, Party (Grupo), Guild (Guilda), and Referral System
import { Router } from "express";
import { extractBearerToken } from "../services/firebaseGovSync.js";
import { atomicAdjustUserCurrency } from "../services/firebaseWallet.js";
import { recordMissionProgress, setMissionStatAtLeast } from "../services/missionsService.js";
import {
  getSocialOverview,
  sendFriendRequest,
  acceptFriendRequest,
  declineOrCancelFriendRequest,
  removeFriend,
  createParty,
  inviteToParty,
  respondPartyInvite,
  leaveParty,
  kickPartyMember,
  createGuild,
  listGuilds,
  joinGuild,
  inviteToGuild,
  respondGuildInvite,
  leaveGuild,
  setGuildMemberRole,
  kickGuildMember,
  postGuildChat,
  addGuildContribution
} from "../services/socialService.js";
import {
  bindReferrer,
  claimReferralMilestone,
  claimReferralWelcomeBonus
} from "../services/referralService.js";

export function createSocialRouter({ adjustWallet = atomicAdjustUserCurrency } = {}) {
  const router = Router();

  const resolveUid = (req, raw) => String(req.authUid || raw || "").trim();

  router.get("/state", (req, res) => {
    const uid = resolveUid(req, req.query?.uid);
    if (!uid) return res.status(400).json({ ok: false, error: "uid is required" });
    const name = req.query?.name ? String(req.query.name) : null;
    return res.json({ ok: true, social: getSocialOverview(uid, name) });
  });

  // --- FRIENDS ---
  router.post("/friend/request", async (req, res) => {
    const { uid: rawUid, name, target, targetUid, targetName } = req.body || {};
    const uid = resolveUid(req, rawUid);
    if (!uid) return res.status(400).json({ ok: false, error: "uid is required" });
    const idToken = extractBearerToken(req);
    const result = await sendFriendRequest(uid, name, target, {
      idToken,
      targetUidHint: targetUid,
      targetNameHint: targetName
    });
    if (!result.ok) return res.status(400).json(result);
    return res.json({ ...result, social: getSocialOverview(uid, name) });
  });

  router.post("/friend/respond", (req, res) => {
    const { uid: rawUid, name, fromUid, accept } = req.body || {};
    const uid = resolveUid(req, rawUid);
    if (!uid || !fromUid) return res.status(400).json({ ok: false, error: "Missing fields" });
    const result = accept
      ? acceptFriendRequest(uid, name, fromUid)
      : declineOrCancelFriendRequest(uid, fromUid, "decline");
    if (!result.ok) return res.status(400).json(result);
    return res.json({ ...result, social: getSocialOverview(uid, name) });
  });

  router.post("/friend/cancel", (req, res) => {
    const { uid: rawUid, name, targetUid } = req.body || {};
    const uid = resolveUid(req, rawUid);
    if (!uid || !targetUid) return res.status(400).json({ ok: false, error: "Missing fields" });
    const result = declineOrCancelFriendRequest(uid, targetUid, "cancel");
    return res.json({ ...result, social: getSocialOverview(uid, name) });
  });

  router.post("/friend/remove", (req, res) => {
    const { uid: rawUid, name, friendUid } = req.body || {};
    const uid = resolveUid(req, rawUid);
    if (!uid || !friendUid) return res.status(400).json({ ok: false, error: "Missing fields" });
    const result = removeFriend(uid, friendUid);
    if (!result.ok) return res.status(400).json(result);
    return res.json({ ...result, social: getSocialOverview(uid, name) });
  });

  // --- PARTY (GRUPO) ---
  router.post("/party/create", (req, res) => {
    const { uid: rawUid, name } = req.body || {};
    const uid = resolveUid(req, rawUid);
    if (!uid) return res.status(400).json({ ok: false, error: "uid is required" });
    const result = createParty(uid, name);
    if (!result.ok) return res.status(400).json(result);
    return res.json({ ...result, social: getSocialOverview(uid, name) });
  });

  router.post("/party/invite", async (req, res) => {
    const { uid: rawUid, name, target, targetUid, targetName } = req.body || {};
    const uid = resolveUid(req, rawUid);
    if (!uid) return res.status(400).json({ ok: false, error: "uid is required" });
    const idToken = extractBearerToken(req);
    const result = await inviteToParty(uid, name, target, {
      idToken,
      targetUidHint: targetUid,
      targetNameHint: targetName
    });
    if (!result.ok) return res.status(400).json(result);
    return res.json({ ...result, social: getSocialOverview(uid, name) });
  });

  router.post("/party/respond", (req, res) => {
    const { uid: rawUid, name, partyId, accept } = req.body || {};
    const uid = resolveUid(req, rawUid);
    if (!uid || !partyId) return res.status(400).json({ ok: false, error: "Missing fields" });
    const result = respondPartyInvite(uid, name, partyId, !!accept);
    if (!result.ok) return res.status(400).json(result);
    return res.json({ ...result, social: getSocialOverview(uid, name) });
  });

  router.post("/party/leave", (req, res) => {
    const { uid: rawUid, name } = req.body || {};
    const uid = resolveUid(req, rawUid);
    if (!uid) return res.status(400).json({ ok: false, error: "uid is required" });
    const result = leaveParty(uid);
    if (!result.ok) return res.status(400).json(result);
    return res.json({ ...result, social: getSocialOverview(uid, name) });
  });

  router.post("/party/kick", (req, res) => {
    const { uid: rawUid, name, targetUid } = req.body || {};
    const uid = resolveUid(req, rawUid);
    if (!uid || !targetUid) return res.status(400).json({ ok: false, error: "Missing fields" });
    const result = kickPartyMember(uid, targetUid);
    if (!result.ok) return res.status(400).json(result);
    return res.json({ ...result, social: getSocialOverview(uid, name) });
  });

  // --- GUILD ---
  router.get("/guild/list", (req, res) => {
    const q = req.query?.q ? String(req.query.q) : "";
    return res.json({ ok: true, guilds: listGuilds(q) });
  });

  router.post("/guild/create", (req, res) => {
    const { uid: rawUid, name, guildName, tag, description } = req.body || {};
    const uid = resolveUid(req, rawUid);
    if (!uid) return res.status(400).json({ ok: false, error: "uid is required" });
    const result = createGuild(uid, name, guildName, tag, description);
    if (!result.ok) return res.status(400).json(result);
    return res.json({ ...result, social: getSocialOverview(uid, name) });
  });

  router.post("/guild/join", (req, res) => {
    const { uid: rawUid, name, guildId } = req.body || {};
    const uid = resolveUid(req, rawUid);
    if (!uid || !guildId) return res.status(400).json({ ok: false, error: "Missing fields" });
    const result = joinGuild(uid, name, guildId);
    if (!result.ok) return res.status(400).json(result);
    return res.json({ ...result, social: getSocialOverview(uid, name) });
  });

  router.post("/guild/invite", async (req, res) => {
    const { uid: rawUid, name, target, targetUid, targetName } = req.body || {};
    const uid = resolveUid(req, rawUid);
    if (!uid) return res.status(400).json({ ok: false, error: "uid is required" });
    const idToken = extractBearerToken(req);
    const result = await inviteToGuild(uid, name, target, {
      idToken,
      targetUidHint: targetUid,
      targetNameHint: targetName
    });
    if (!result.ok) return res.status(400).json(result);
    return res.json({ ...result, social: getSocialOverview(uid, name) });
  });

  router.post("/guild/respond", (req, res) => {
    const { uid: rawUid, name, guildId, accept } = req.body || {};
    const uid = resolveUid(req, rawUid);
    if (!uid || !guildId) return res.status(400).json({ ok: false, error: "Missing fields" });
    const result = respondGuildInvite(uid, name, guildId, !!accept);
    if (!result.ok) return res.status(400).json(result);
    return res.json({ ...result, social: getSocialOverview(uid, name) });
  });

  router.post("/guild/leave", (req, res) => {
    const { uid: rawUid, name } = req.body || {};
    const uid = resolveUid(req, rawUid);
    if (!uid) return res.status(400).json({ ok: false, error: "uid is required" });
    const result = leaveGuild(uid);
    if (!result.ok) return res.status(400).json(result);
    return res.json({ ...result, social: getSocialOverview(uid, name) });
  });

  router.post("/guild/role", (req, res) => {
    const { uid: rawUid, name, targetUid, role } = req.body || {};
    const uid = resolveUid(req, rawUid);
    if (!uid || !targetUid || !role) return res.status(400).json({ ok: false, error: "Missing fields" });
    const result = setGuildMemberRole(uid, targetUid, role);
    if (!result.ok) return res.status(400).json(result);
    return res.json({ ...result, social: getSocialOverview(uid, name) });
  });

  router.post("/guild/kick", (req, res) => {
    const { uid: rawUid, name, targetUid } = req.body || {};
    const uid = resolveUid(req, rawUid);
    if (!uid || !targetUid) return res.status(400).json({ ok: false, error: "Missing fields" });
    const result = kickGuildMember(uid, targetUid);
    if (!result.ok) return res.status(400).json(result);
    return res.json({ ...result, social: getSocialOverview(uid, name) });
  });

  router.post("/guild/chat", (req, res) => {
    const { uid: rawUid, name, text } = req.body || {};
    const uid = resolveUid(req, rawUid);
    if (!uid) return res.status(400).json({ ok: false, error: "uid is required" });
    const result = postGuildChat(uid, name, text);
    if (!result.ok) return res.status(400).json(result);
    return res.json({ ...result, social: getSocialOverview(uid, name) });
  });

  router.post("/guild/donate", async (req, res) => {
    const { uid: rawUid, name, amount } = req.body || {};
    const uid = resolveUid(req, rawUid);
    const amt = Math.floor(Number(amount) || 0);
    if (!uid || amt <= 0) return res.status(400).json({ ok: false, error: "Valor inválido." });

    const idToken = extractBearerToken(req);
    let walletDeducted = false;
    if (idToken) {
      const wRes = await adjustWallet(uid, idToken, "bronze", -amt);
      if (!wRes.ok) {
        return res.status(400).json({ ok: false, error: wRes.error || "Bronze insuficiente." });
      }
      walletDeducted = true;
    }

    const result = addGuildContribution(uid, amt);
    if (!result.ok) {
      if (walletDeducted && idToken) {
        await adjustWallet(uid, idToken, "bronze", amt).catch(() => {});
      }
      return res.status(400).json(result);
    }
    return res.json({ ...result, walletDeducted, donatedBronze: amt, social: getSocialOverview(uid, name) });
  });

  // --- REFERRAL ---
  router.post("/referral/bind", (req, res) => {
    const { uid: rawUid, name, code } = req.body || {};
    const uid = resolveUid(req, rawUid);
    if (!uid || !code) return res.status(400).json({ ok: false, error: "Código de convite obrigatório." });
    const result = bindReferrer(uid, name, code);
    if (!result.ok) return res.status(400).json(result);

    if (result.referrerUid) {
      recordMissionProgress(result.referrerUid, "referrals_count", 1);
      setMissionStatAtLeast(result.referrerUid, "referrals_count", result.referredCount || 1);
    }
    return res.json({ ...result, social: getSocialOverview(uid, name) });
  });

  router.post("/referral/claim-milestone", async (req, res) => {
    const { uid: rawUid, name, milestoneId } = req.body || {};
    const uid = resolveUid(req, rawUid);
    if (!uid || !milestoneId) return res.status(400).json({ ok: false, error: "Missing fields" });

    const result = claimReferralMilestone(uid, milestoneId);
    if (!result.ok) return res.status(400).json(result);

    const idToken = extractBearerToken(req);
    let firebaseSynced = false;
    if (idToken) {
      const rBronze = result.reward.bronze > 0 ? await adjustWallet(uid, idToken, "bronze", result.reward.bronze) : { ok: true };
      const rPp = result.reward.pp > 0 ? await adjustWallet(uid, idToken, "pp", result.reward.pp) : { ok: true };
      firebaseSynced = Boolean(rBronze?.ok && rPp?.ok);
    }

    return res.json({
      ...result,
      firebaseSynced,
      social: getSocialOverview(uid, name)
    });
  });

  router.post("/referral/claim-welcome", async (req, res) => {
    const { uid: rawUid, name } = req.body || {};
    const uid = resolveUid(req, rawUid);
    if (!uid) return res.status(400).json({ ok: false, error: "uid is required" });

    const result = claimReferralWelcomeBonus(uid);
    if (!result.ok) return res.status(400).json(result);

    const idToken = extractBearerToken(req);
    let firebaseSynced = false;
    if (idToken) {
      const rBronze = await adjustWallet(uid, idToken, "bronze", result.reward.bronze);
      const rPp = await adjustWallet(uid, idToken, "pp", result.reward.pp);
      firebaseSynced = Boolean(rBronze?.ok && rPp?.ok);
    }

    return res.json({
      ...result,
      firebaseSynced,
      social: getSocialOverview(uid, name)
    });
  });

  return router;
}

export default createSocialRouter();
