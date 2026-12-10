// ─────────────────────────────────────────────────────────────
//  Correio (Post Office / Mailbox) System
//  - Keeps track of unclaimed 30-min shift rewards
//  - Keeps track of Daily Pool rewards (synced 1x per UTC date with Firebase)
//  - Sends Firebase Bearer ID token so server hydrates & persists pool ledgers
//  - Notifies player when offline pool rewards are ready to claim
// ─────────────────────────────────────────────────────────────
import { S } from "../state.js";
import { commit, savePath } from "./db.js";
import { increment } from "../firebase.js";
import { t, getLang, fmtNum } from "../i18n.js";
import { toast } from "../ui/toast.js";
import { emit, on } from "../bus.js";
import { requestCaptchaVerification } from "../ui/modals/captchaModal.js";

let langWatcherReady = false;

let mailState = {
  mails: [],
  unreadCount: 0,
  totalClaimableBronze: 0,
  shiftClaimableBronze: 0,
  dailyClaimableBronze: 0,
  loading: false,
  claiming: false
};

let syncTimer = null;
let lastNotifiedUid = null;
let lastNotifiedPoolTotal = 0;

export const getMailState = () => mailState;

async function getAuthHeaders(includeJson = false) {
  const headers = {};
  if (includeJson) headers["Content-Type"] = "application/json";
  try {
    if (S.user && typeof S.user.getIdToken === "function") {
      const token = await S.user.getIdToken();
      if (token) headers["Authorization"] = `Bearer ${token}`;
    }
  } catch (err) {
    console.warn("[mail] Failed to get ID token:", err);
  }
  return headers;
}

function getClaimedDailyDatesMap() {
  const src = S.save?.workstation?.claimedDailyDates;
  return src && typeof src === "object" ? src : {};
}

function getClaimedShiftCyclesMap() {
  const src = S.save?.workstation?.claimedShiftCycles;
  return src && typeof src === "object" ? src : {};
}

function getRecentKeys(mapObj, limit = 60) {
  return Object.keys(mapObj)
    .filter((k) => mapObj[k])
    .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
    .slice(0, limit);
}

export async function fetchInbox() {
  if (!S.uid) return mailState;
  mailState.loading = true;
  try {
    const params = new URLSearchParams();
    params.set("lang", getLang());
    const dKeys = getRecentKeys(getClaimedDailyDatesMap(), 60);
    const sKeys = getRecentKeys(getClaimedShiftCyclesMap(), 60);
    if (dKeys.length > 0) params.set("claimedDates", dKeys.join(","));
    if (sKeys.length > 0) params.set("claimedShifts", sKeys.join(","));
    const qs = params.toString();

    const headers = await getAuthHeaders(false);
    const res = await fetch(`/api/mail/inbox/${encodeURIComponent(S.uid)}${qs ? `?${qs}` : ""}`, { headers });
    if (res.ok) {
      const data = await res.json();
      mailState.mails = data.mails || [];
      mailState.unreadCount = data.unreadCount || 0;
      mailState.totalClaimableBronze = data.totalClaimableBronze || 0;
      mailState.shiftClaimableBronze = data.shiftClaimableBronze || 0;
      mailState.dailyClaimableBronze = data.dailyClaimableBronze || 0;

      const poolReadyTotal = mailState.shiftClaimableBronze + mailState.dailyClaimableBronze;
      if (lastNotifiedUid !== S.uid) {
        lastNotifiedUid = S.uid;
        lastNotifiedPoolTotal = 0;
      }
      if (poolReadyTotal > lastNotifiedPoolTotal && poolReadyTotal > 0) {
        lastNotifiedPoolTotal = poolReadyTotal;
        toast(t("mail.poolReadyToast", { n: poolReadyTotal }), "good", 6000);
      } else if (poolReadyTotal === 0) {
        lastNotifiedPoolTotal = 0;
      }

      emit("mail", mailState);
    }
  } catch (err) {
    console.warn("[mail] Error fetching inbox:", err);
  } finally {
    mailState.loading = false;
  }
  return mailState;
}

async function processClaimRequest(payload, successMsgKey) {
  if (!S.uid || mailState.claiming) return false;

  const isPoolReward = payload.claimAll
    ? ((mailState.shiftClaimableBronze || 0) > 0 || (mailState.dailyClaimableBronze || 0) > 0 || (Array.isArray(mailState.mails) && mailState.mails.some((m) => (m.type === "shift_reward" || m.type === "daily_pool") && !m.claimed)))
    : (payload.mailId && (payload.mailId.startsWith("shift_reward_") || payload.mailId.startsWith("daily_pool_")));

  let captchaToken = null;
  if (isPoolReward) {
    captchaToken = await requestCaptchaVerification({
      title: t("captcha.mailClaimPoolTitle"),
      confirmQuestion: t("captcha.mailClaimPoolQuestion"),
      confirmLabel: t("captcha.mailClaimPoolConfirmCheck")
    });
    if (!captchaToken) return false;
  }

  mailState.claiming = true;
  emit("mail", mailState);
  try {
    const headers = await getAuthHeaders(true);
    const res = await fetch("/api/mail/claim", {
      method: "POST",
      headers,
      body: JSON.stringify({
        uid: S.uid,
        claimedDailyDates: getClaimedDailyDatesMap(),
        claimedShiftCycles: getClaimedShiftCyclesMap(),
        captchaToken: captchaToken || undefined,
        ...payload
      })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      toast(t("msg.error"), "bad");
      return false;
    }

    const bronze = Number(data.claimedBronze) || 0;
    const items = data.claimedItems || {};
    const claimedDates = Array.isArray(data.claimedDates) ? data.claimedDates : [];
    const claimedShiftCycles = Array.isArray(data.claimedShiftCycles) ? data.claimedShiftCycles : [];
    const nowTs = Date.now();

    const updates = {};
    if (bronze > 0) {
      updates[savePath(S.uid, "wallet/bronze")] = increment(bronze);
    }
    for (const [itemKey, qty] of Object.entries(items)) {
      if (qty > 0) updates[savePath(S.uid, `inv/${itemKey}`)] = increment(qty);
    }
    for (const dateKey of claimedDates) {
      updates[savePath(S.uid, `workstation/claimedDailyDates/${dateKey}`)] = nowTs;
    }
    for (const cycleId of claimedShiftCycles) {
      updates[savePath(S.uid, `workstation/claimedShiftCycles/${cycleId}`)] = nowTs;
    }

    if (Object.keys(updates).length === 0) {
      toast(t("mail.nothingToClaim"), "alt");
      await fetchInbox();
      return false;
    }

    const ok = await commit(updates);
    if (ok) {
      if (!S.save.workstation || typeof S.save.workstation !== "object") {
        S.save.workstation = { claimedDailyDates: {}, claimedShiftCycles: {} };
      }
      if (!S.save.workstation.claimedDailyDates) S.save.workstation.claimedDailyDates = {};
      if (!S.save.workstation.claimedShiftCycles) S.save.workstation.claimedShiftCycles = {};
      for (const d of claimedDates) S.save.workstation.claimedDailyDates[d] = nowTs;
      for (const c of claimedShiftCycles) S.save.workstation.claimedShiftCycles[String(c)] = nowTs;

      if (data.claimId) {
        const confirmHeaders = await getAuthHeaders(true);
        await fetch("/api/mail/claim-confirm", {
          method: "POST",
          headers: confirmHeaders,
          body: JSON.stringify({ uid: S.uid, claimId: data.claimId })
        }).catch(() => {});
      }
      if (bronze > 0 && S.save?.wallet) {
        S.save.wallet.bronze = (S.save.wallet.bronze || 0) + bronze;
      }
      emit("save");
      if (bronze > 0) {
        emit("coinsReceived", { bronze });
        toast(t(successMsgKey, { n: bronze }), "good");
      }
      await fetchInbox();
      return true;
    }

    if (data.claimId) {
      const rbHeaders = await getAuthHeaders(true);
      await fetch("/api/mail/claim-rollback", {
        method: "POST",
        headers: rbHeaders,
        body: JSON.stringify({ uid: S.uid, claimId: data.claimId })
      }).catch(() => {});
    }
    return false;
  } catch (err) {
    console.error("[mail] Claim failed:", err);
    toast(t("msg.error"), "bad");
    return false;
  } finally {
    mailState.claiming = false;
    emit("mail", mailState);
  }
}

export async function claimMail(mailId) {
  if (!mailId) return false;
  return processClaimRequest({ mailId }, "mail.claimedSuccess");
}

export async function claimAllMail() {
  return processClaimRequest({ claimAll: true }, "mail.claimAllSuccess");
}

export async function sendGiftMail(recipientQuery, bronzeAmount, message) {
  if (!S.uid) return false;
  const cleanRecipient = String(recipientQuery || "").trim();
  const bronze = Math.floor(Number(bronzeAmount) || 0);
  if (!cleanRecipient || bronze < 1) {
    toast(t("mail.giftError"), "bad");
    return false;
  }

  const captchaToken = await requestCaptchaVerification({
    title: t("captcha.giftTitle"),
    confirmQuestion: t("captcha.giftQuestion", { amount: fmtNum(bronze), recipient: cleanRecipient }),
    detailsText: t("captcha.giftDetails", { tax: 10, total: fmtNum(bronze + 10) })
  });
  if (!captchaToken) return false;

  try {
    const headers = await getAuthHeaders(true);
    const res = await fetch("/api/mail/send-gift", {
      method: "POST",
      headers,
      body: JSON.stringify({
        uid: S.uid,
        senderUid: S.uid,
        senderName: S.profile?.username || "",
        recipientQuery: cleanRecipient,
        bronzeAmount: bronze,
        message,
        captchaToken
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      if (data.errorCode === "INSUFFICIENT_BRONZE") {
        toast(t("mail.giftInsufficientBronze", {
          needed: data.needed || (bronze + 10),
          current: data.currentBronze ?? (S.save?.wallet?.bronze || 0)
        }), "bad", 4500);
      } else if (data.errorCode === "RECIPIENT_NOT_FOUND") {
        toast(t("mail.giftRecipientNotFound", { name: cleanRecipient }), "bad", 4500);
      } else if (data.errorCode === "SELF_GIFT") {
        toast(t("mail.giftSelfError"), "bad", 4500);
      } else {
        toast(data.error || t("mail.giftError"), "bad");
      }
      return false;
    }
    if (typeof data.remainingBronze === "number" && S.save?.wallet) {
      S.save.wallet.bronze = data.remainingBronze;
      emit("save");
    }
    toast(t("mail.giftSentSuccess", { name: data.recipientName || cleanRecipient }), "good");
    fetchInbox();
    return true;
  } catch (err) {
    console.error("[mail] Send gift failed:", err);
    toast(t("mail.giftError"), "bad");
    return false;
  }
}

export async function markMailRead(mailId, { emitEvent = true } = {}) {
  if (!S.uid || !mailId) return false;
  const m = mailState.mails.find((x) => x.id === mailId);
  if (m && !m.read) {
    m.read = true;
    mailState.unreadCount = mailState.mails.filter((x) => !x.read || (x.reward && !x.claimed)).length;
    getAuthHeaders(true)
      .then((headers) =>
        fetch("/api/mail/mark-read", {
          method: "POST",
          headers,
          body: JSON.stringify({ uid: S.uid, mailId })
        })
      )
      .catch(() => {});
    if (emitEvent) emit("mail", mailState);
    return true;
  }
  return false;
}

export function startMailSync() {
  stopMailSync();
  if (!langWatcherReady) {
    langWatcherReady = true;
    on("lang", () => { if (S.uid) fetchInbox(); });
  }
  fetchInbox();
  syncTimer = setInterval(fetchInbox, 30_000);
}

export function stopMailSync() {
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
  lastNotifiedUid = null;
  lastNotifiedPoolTotal = 0;
  mailState = {
    mails: [],
    unreadCount: 0,
    totalClaimableBronze: 0,
    shiftClaimableBronze: 0,
    dailyClaimableBronze: 0,
    loading: false,
    claiming: false
  };
}
