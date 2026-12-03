import { Router } from "express";
import crypto from "crypto";
import { dbState, saveDb } from "../db.js";
import {
  getDailyPoolView,
  settlePastDailyPools,
  ensureWorkstationUserRecord,
  beginDailyPoolClaim,
  confirmDailyPoolClaim,
  rollbackDailyPoolClaim
} from "../services/dailyPool.js";
import {
  getOrUpdateWorkstationUser,
  beginShiftClaim,
  confirmShiftClaim,
  rollbackShiftClaim
} from "../services/workstationShift.js";
import {
  resolveOptionalFirebaseUid,
  hydrateUserPoolFromFirebase,
  syncAllPlayersPoolFromFirebase,
  persistUserPoolToFirebase
} from "../services/firebasePoolSync.js";
import {
  atomicAdjustUserCurrency,
  readUserProfileFromRtdb,
  resolveRecipientByQuery
} from "../services/firebaseWallet.js";
import { verifyAdsLabToken } from "./captcha.js";

function ensureUserMailbox(uid, lang = "pt") {
  const isEn = lang === "en";
  if (!dbState.userMail) dbState.userMail = {};
  if (!Array.isArray(dbState.userMail[uid])) {
    dbState.userMail[uid] = [];
    dbState.userMail[uid].push({
      id: `welcome_${uid}`,
      type: "system",
      sender: isEn ? "Central Post Office" : "Correios Centrais",
      senderIcon: "📮",
      subject: isEn ? "Welcome to Kwanza Post Office!" : "Bem-vindo ao Correio de Kwanza!",
      body: isEn
        ? "Here you receive your official mail, important notices, and accumulated rewards from Job Center shifts (30 min) or the Daily Pool. Unclaimed rewards stay safely stored here for up to 7 days!"
        : "Aqui recebes a tua correspondência oficial, avisos importantes e todas as recompensas acumuladas de turnos no Posto de Trabalho (30 min) ou participações na Pool Diária. Os prémios ficam guardados aqui com segurança por até 7 dias!",
      reward: { bronze: 5 },
      claimed: false,
      read: false,
      createdAt: Date.now()
    });
    saveDb();
  }
  return dbState.userMail[uid];
}

function formatCustomMailForLang(m, uid, lang) {
  if (!m || m.id !== `welcome_${uid}`) return m;
  const isEn = lang === "en";
  return {
    ...m,
    sender: isEn ? "Central Post Office" : "Correios Centrais",
    subject: isEn ? "Welcome to Kwanza Post Office!" : "Bem-vindo ao Correio de Kwanza!",
    body: isEn
      ? "Here you receive your official mail, important notices, and accumulated rewards from Job Center shifts (30 min) or the Daily Pool. Unclaimed rewards stay safely stored here for up to 7 days!"
      : "Aqui recebes a tua correspondência oficial, avisos importantes e todas as recompensas acumuladas de turnos no Posto de Trabalho (30 min) ou participações na Pool Diária. Os prémios ficam guardados aqui com segurança por até 7 dias!"
  };
}

function ensurePendingMailClaims() {
  if (!dbState.pendingMailClaims || typeof dbState.pendingMailClaims !== "object") {
    dbState.pendingMailClaims = {};
  }
  return dbState.pendingMailClaims;
}

export function createMailRouter({
  adjustWallet = atomicAdjustUserCurrency,
  resolveRecipient = resolveRecipientByQuery,
  readProfile = readUserProfileFromRtdb,
  verifyCaptcha = null
} = {}) {
  const router = Router();
  const usingDefaultWallet = adjustWallet === atomicAdjustUserCurrency;
  const effectiveVerifyCaptcha = typeof verifyCaptcha === "function"
    ? verifyCaptcha
    : (usingDefaultWallet ? verifyAdsLabToken : null);

  router.get("/inbox/:uid", async (req, res) => {
    const rawUid = String(req.params.uid || "");
    if (!rawUid) return res.status(400).json({ error: "UID is required" });

    const lang = req.query.lang === "en" ? "en" : "pt";
    const isEn = lang === "en";

    const auth = await resolveOptionalFirebaseUid(req, rawUid);
    const uid = auth.verified ? auth.uid : rawUid;

    const knownDailyDates = req.query.claimedDates ? String(req.query.claimedDates) : null;
    const knownShiftCycles = req.query.claimedShifts ? String(req.query.claimedShifts) : null;

    if (auth.idToken) {
      await Promise.all([
        hydrateUserPoolFromFirebase(uid, auth.idToken),
        syncAllPlayersPoolFromFirebase(auth.idToken)
      ]);
    } else {
      await syncAllPlayersPoolFromFirebase("");
    }

    settlePastDailyPools();
    const { state: wsState } = getOrUpdateWorkstationUser(uid, null, knownShiftCycles);
    const dailyView = getDailyPoolView(uid, Date.now(), knownDailyDates);
    const userRecord = ensureWorkstationUserRecord(uid);
    const customMails = ensureUserMailbox(uid, lang);

    const mails = [];
    let totalClaimableBronze = 0;

    // 1. Shift rewards from Workstation 30-min shifts (only unclaimed cycles!)
    const shiftBronze = wsState.readyToClaimBronze || 0;
    if (shiftBronze > 0) {
      totalClaimableBronze += shiftBronze;
      const unclaimedShifts = Array.isArray(wsState.history)
        ? wsState.history.filter((h) => h && !h.claimed && (h.bronzeEarned || 0) > 0).slice(0, 5)
        : [];
      const shiftSummary = unclaimedShifts.length > 0
        ? (isEn ? " Ready shifts: " : " Turnos prontos: ") + unclaimedShifts.map((h) => `${h.depositedPP} PP → +${h.bronzeEarned} 🥉`).join(" · ") + "."
        : "";
      mails.push({
        id: `shift_reward_${uid}`,
        type: "shift_reward",
        sender: isEn ? "Job Center" : "Posto de Trabalho",
        senderIcon: "🔨",
        subject: isEn ? "30-Minute Shift Reward" : "Recompensa de Turno(s) de 30 Minutos",
        body: isEn
          ? `Your 30-minute Job Center shifts were processed and saved! You have ${shiftBronze} accumulated bronze coins ready to claim.${shiftSummary}`
          : `Os teus turnos de 30 min no Posto de Trabalho foram processados e guardados! Tens ${shiftBronze} moedas de bronze acumuladas e prontas para levantamento.${shiftSummary}`,
        reward: { bronze: shiftBronze },
        claimed: false,
        read: false,
        createdAt: (unclaimedShifts[0]?.completedAt) || Date.now()
      });
    }

    // 2. Daily Pool rewards (only unclaimed UTC dates!)
    const dailyBronze = dailyView.dailyReadyToClaimBronze || 0;
    if (dailyBronze > 0) {
      totalClaimableBronze += dailyBronze;
      const unclaimedDaily = Array.isArray(userRecord.dailyHistory)
        ? userRecord.dailyHistory.filter((d) => d && !d.claimed && (d.bronzeEarned || 0) > 0).slice(0, 5)
        : [];
      const dailySummary = unclaimedDaily.length > 0
        ? (isEn ? " Ready days: " : " Dias prontos: ") + unclaimedDaily.map((d) => `${d.date} (#${d.rank}: +${d.bronzeEarned} 🥉)`).join(" · ") + "."
        : "";
      mails.push({
        id: `daily_pool_${uid}`,
        type: "daily_pool",
        sender: isEn ? "Kwanza Daily Pool" : "Pool Diária de Kwanza",
        senderIcon: "🏆",
        subject: isEn ? "Kwanza Daily Pool Prize" : "Prémio da Pool Diária de Kwanza",
        body: isEn
          ? `Congrats on participating in the Daily Pool! You have ${dailyBronze} bronze coins from previous days ready for a one-time claim.${dailySummary}`
          : `Parabéns pela tua participação na Pool Diária! Tens ${dailyBronze} moedas de bronze de dias anteriores prontas para levantamento único.${dailySummary}`,
        reward: { bronze: dailyBronze },
        claimed: false,
        read: false,
        createdAt: (unclaimedDaily[0]?.settledAt) || Date.now()
      });
    }

    // 3. VIP Ad Exemption Certificate / Notice
    const adEntry = dbState.adExemptions?.[uid];
    const now = Date.now();
    if (adEntry && adEntry.exemptUntil > now) {
      const daysLeft = Math.ceil((adEntry.exemptUntil - now) / (24 * 60 * 60 * 1000));
      const dateStr = new Date(adEntry.exemptUntil).toLocaleDateString(isEn ? "en-US" : "pt-PT");
      mails.push({
        id: `vip_notice_${uid}`,
        type: "vip_status",
        sender: isEn ? "VIP Administration" : "Administração VIP",
        senderIcon: "👑",
        subject: isEn ? "👑 VIP Ad Exemption Certificate" : "👑 Certificado de Isenção de Anúncios VIP",
        body: isEn
          ? `Your VIP Ad Exemption status is active until ${dateStr} (${daysLeft} days remaining). During this period you are completely exempt from mandatory ads. Thank you for supporting Kwanza Live!`
          : `O teu estatuto VIP de isenção de anúncios está ativo e válido até ${dateStr} (${daysLeft} dias restantes). Durante este período estás totalmente isento de anúncios obrigatórios. Obrigado por apoiares o Kwanza Live!`,
        reward: null,
        claimed: true,
        read: true,
        createdAt: adEntry.updatedAt || now
      });
    }

    // 4. Custom & system mails
    for (const m of customMails) {
      if (m.reward?.bronze && !m.claimed) {
        totalClaimableBronze += m.reward.bronze;
      }
      mails.push(formatCustomMailForLang(m, uid, lang));
    }

    mails.sort((a, b) => {
      const aHasReward = a.reward && !a.claimed ? 1 : 0;
      const bHasReward = b.reward && !b.claimed ? 1 : 0;
      if (bHasReward !== aHasReward) return bHasReward - aHasReward;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });

    const unreadCount = mails.filter((m) => !m.read || (m.reward && !m.claimed)).length;

    if (auth.idToken) {
      persistUserPoolToFirebase(uid, auth.idToken).catch(() => {});
    }

    res.json({
      mails,
      unreadCount,
      totalClaimableBronze,
      shiftClaimableBronze: shiftBronze,
      dailyClaimableBronze: dailyBronze,
      serverTimeUtc: now
    });
  });

  router.post("/claim", async (req, res) => {
    const { uid: rawUid, mailId, claimAll, claimedDailyDates, claimedShiftCycles, captchaToken } = req.body || {};
    if (!rawUid) return res.status(400).json({ error: "UID is required" });

    const auth = await resolveOptionalFirebaseUid(req, rawUid);
    const key = auth.verified ? auth.uid : String(rawUid);

    if (auth.idToken) {
      await hydrateUserPoolFromFirebase(key, auth.idToken);
    }

    settlePastDailyPools();
    const { state: wsState } = getOrUpdateWorkstationUser(key, null, claimedShiftCycles);
    const userRecord = ensureWorkstationUserRecord(key);
    const customMails = ensureUserMailbox(key);

    const isPoolReward = claimAll
      ? ((wsState.readyToClaimBronze || 0) > 0 || (userRecord.dailyReadyToClaimBronze || 0) > 0)
      : (mailId === `shift_reward_${key}` || mailId === `daily_pool_${key}`);

    if (isPoolReward && effectiveVerifyCaptcha) {
      if (!captchaToken) {
        return res.status(403).json({
          success: false,
          error: "Verificação de segurança (captcha) obrigatória para levantar prémios da Pool nos Correios.",
          errorCode: "CAPTCHA_REQUIRED"
        });
      }
      const capCheck = await effectiveVerifyCaptcha(captchaToken);
      if (!capCheck?.valid) {
        return res.status(403).json({
          success: false,
          error: capCheck?.error || "Captcha inválido ou ainda não resolvido.",
          errorCode: capCheck?.errorCode || "CAPTCHA_FAILED"
        });
      }
    }

    let claimedBronze = 0;
    let shiftClaimId = null;
    let dailyClaimId = null;
    let claimedDates = [];
    let claimedShiftCycleIds = [];
    const claimedCustomIds = [];
    const claimedItems = {};

    const handleClaimShift = () => {
      const r = beginShiftClaim(key, claimedShiftCycles);
      if (r.allowed && r.claimedBronze > 0) {
        claimedBronze += r.claimedBronze;
        shiftClaimId = r.claimId;
        claimedShiftCycleIds = r.claimedShiftCycles || [];
      }
    };

    const handleClaimDaily = () => {
      const r = beginDailyPoolClaim(key, claimedDailyDates);
      if (r.allowed && r.claimedBronze > 0) {
        claimedBronze += r.claimedBronze;
        dailyClaimId = r.claimId;
        claimedDates = r.claimedDates || [];
      }
    };

    const handleClaimCustom = (m) => {
      if (m && !m.claimed && m.reward) {
        if (m.reward.bronze) claimedBronze += m.reward.bronze;
        if (m.reward.items) {
          for (const [k, v] of Object.entries(m.reward.items)) {
            claimedItems[k] = (claimedItems[k] || 0) + v;
          }
        }
        m.claimed = true;
        m.read = true;
        m.claimedAt = Date.now();
        claimedCustomIds.push(m.id);
      }
    };

    if (claimAll) {
      handleClaimShift();
      handleClaimDaily();
      for (const m of customMails) handleClaimCustom(m);
    } else if (mailId === `shift_reward_${key}`) {
      handleClaimShift();
    } else if (mailId === `daily_pool_${key}`) {
      handleClaimDaily();
    } else {
      const target = customMails.find((m) => m.id === mailId);
      if (target) handleClaimCustom(target);
    }

    let claimId = null;
    if (claimedBronze > 0 || Object.keys(claimedItems).length > 0) {
      claimId = crypto.randomUUID();
      const pending = ensurePendingMailClaims();
      pending[claimId] = {
        uid: key,
        status: "pending",
        shiftClaimId,
        dailyClaimId,
        claimedCustomIds,
        createdAt: Date.now()
      };
      const cutoff = Date.now() - 30 * 60 * 1000;
      for (const [cid, entry] of Object.entries(pending)) {
        if (entry.status !== "pending" && entry.createdAt < cutoff) delete pending[cid];
      }
    }

    saveDb();

    res.json({
      success: true,
      claimId,
      claimedBronze,
      claimedItems,
      claimedDates,
      claimedShiftCycles: claimedShiftCycleIds,
      remainingShiftBronze: wsState.readyToClaimBronze || 0,
      remainingDailyBronze: userRecord.dailyReadyToClaimBronze || 0
    });
  });

  router.post("/claim-confirm", async (req, res) => {
    const { uid: rawUid, claimId } = req.body || {};
    const auth = await resolveOptionalFirebaseUid(req, rawUid);
    const key = auth.verified ? auth.uid : String(rawUid || "");
    const pending = ensurePendingMailClaims();
    const entry = claimId && pending[claimId];
    if (entry && entry.uid === key && entry.status === "pending") {
      entry.status = "confirmed";
      entry.updatedAt = Date.now();
      if (entry.shiftClaimId) confirmShiftClaim(key, entry.shiftClaimId);
      if (entry.dailyClaimId) confirmDailyPoolClaim(key, entry.dailyClaimId);
      delete pending[claimId];
      saveDb();
    }
    if (key && auth.idToken) {
      await persistUserPoolToFirebase(key, auth.idToken);
    }
    res.json({ success: true });
  });

  router.post("/claim-rollback", async (req, res) => {
    const { uid: rawUid, claimId } = req.body || {};
    const auth = await resolveOptionalFirebaseUid(req, rawUid);
    const key = auth.verified ? auth.uid : String(rawUid || "");
    const pending = ensurePendingMailClaims();
    const entry = claimId && pending[claimId];
    if (entry && entry.uid === key && entry.status === "pending") {
      entry.status = "rolled_back";
      entry.updatedAt = Date.now();
      const customMails = ensureUserMailbox(key);

      if (entry.shiftClaimId) rollbackShiftClaim(key, entry.shiftClaimId);
      if (entry.dailyClaimId) rollbackDailyPoolClaim(key, entry.dailyClaimId);

      for (const cid of entry.claimedCustomIds || []) {
        const m = customMails.find((x) => x.id === cid);
        if (m) {
          m.claimed = false;
          delete m.claimedAt;
        }
      }
      delete pending[claimId];
      saveDb();
    }
    if (key && auth.idToken) {
      await persistUserPoolToFirebase(key, auth.idToken);
    }
    res.json({ success: true });
  });

  router.post("/send-gift", async (req, res) => {
    const { uid: rawUid, senderUid, senderName, recipientQuery, bronzeAmount, message, captchaToken } = req.body || {};
    const effectiveSender = rawUid || senderUid;
    const cleanRecipient = typeof recipientQuery === "string" ? recipientQuery.trim() : "";
    if (!effectiveSender || !cleanRecipient) {
      return res.status(400).json({ error: "Sender and recipient required" });
    }

    const auth = usingDefaultWallet
      ? await resolveOptionalFirebaseUid(req, effectiveSender)
      : { verified: true, uid: String(effectiveSender), idToken: "test-token" };

    if (usingDefaultWallet && (!auth.verified || !auth.idToken)) {
      return res.status(401).json({ error: "Authentication required", errorCode: "AUTH_REQUIRED" });
    }

    const key = auth.verified ? auth.uid : String(effectiveSender);
    const taxFee = 10; // bronze tax fee
    const bronze = Math.floor(Number(bronzeAmount));
    if (!Number.isFinite(bronze) || bronze < 1 || bronze > 10_000_000) {
      return res.status(400).json({ error: "Bronze amount must be at least 1", errorCode: "INVALID_AMOUNT" });
    }
    const totalCost = bronze + taxFee;

    const recipient = await resolveRecipient(cleanRecipient, auth.idToken || "");
    if (!recipient || !recipient.uid) {
      return res.status(404).json({ error: "Recipient player not found", errorCode: "RECIPIENT_NOT_FOUND" });
    }

    if (effectiveVerifyCaptcha) {
      if (!captchaToken) {
        return res.status(403).json({
          error: "Verificação de segurança (captcha) obrigatória para enviar presentes.",
          errorCode: "CAPTCHA_REQUIRED"
        });
      }
      const capCheck = await effectiveVerifyCaptcha(captchaToken);
      if (!capCheck?.valid) {
        return res.status(403).json({
          error: capCheck?.error || "Captcha inválido ou ainda não resolvido.",
          errorCode: capCheck?.errorCode || "CAPTCHA_FAILED"
        });
      }
    }

    const debit = await adjustWallet(key, auth.idToken || "", "bronze", -totalCost);
    if (!debit.ok) {
      if (debit.errorCode === "INSUFFICIENT_FUNDS") {
        return res.status(400).json({
          error: "Not enough bronze coins (includes 10 bronze tax fee)",
          errorCode: "INSUFFICIENT_BRONZE",
          needed: totalCost,
          currentBronze: debit.current
        });
      }
      return res.status(502).json({
        error: debit.error || "Failed to charge bronze coins",
        errorCode: debit.errorCode || "WALLET_ERROR"
      });
    }

    let resolvedSenderName = typeof senderName === "string" ? senderName.trim() : "";
    try {
      const profile = await readProfile(key, auth.idToken || "");
      if (profile?.username) resolvedSenderName = profile.username;
    } catch (_) {}
    if (!resolvedSenderName) resolvedSenderName = key;

    try {
      const recipientMails = ensureUserMailbox(recipient.uid, "pt");
      const giftId = `gift_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      recipientMails.unshift({
        id: giftId,
        type: "gift",
        fromUid: key,
        sender: resolvedSenderName,
        senderIcon: "🎁",
        subject: `🎁 Presente de ${resolvedSenderName}`,
        body: message ? String(message).slice(0, 300) : "Recebeste um presente especial!",
        reward: { bronze },
        claimed: false,
        read: false,
        createdAt: Date.now()
      });

      saveDb();
    } catch (err) {
      await adjustWallet(key, auth.idToken || "", "bronze", totalCost).catch(() => {});
      return res.status(500).json({ error: err?.message || "Failed to deliver gift" });
    }

    if (key && auth.idToken && usingDefaultWallet) {
      persistUserPoolToFirebase(key, auth.idToken).catch(() => {});
    }

    res.json({
      success: true,
      taxCharged: taxFee,
      bronzeSent: bronze,
      totalCost,
      remainingBronze: debit.current,
      recipientUid: recipient.uid,
      recipientName: recipient.username || cleanRecipient
    });
  });

  router.post("/mark-read", (req, res) => {
    const { uid, mailId } = req.body || {};
    if (!uid || !mailId) return res.status(400).json({ error: "UID and mailId required" });

    const customMails = ensureUserMailbox(String(uid));
    const target = customMails.find((m) => m.id === mailId);
    if (target) {
      target.read = true;
      saveDb();
    }
    res.json({ success: true });
  });

  return router;
}

export default createMailRouter();
