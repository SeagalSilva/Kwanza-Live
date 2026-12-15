// Posto de Trabalho (Job Center) client system.
// Server-authoritative & persistent: syncs Firebase claimed ledgers + signed serverLedger with server DB,
// authenticates via Firebase Bearer ID token, preserves UI state on transient errors, and updates wallet immediately.
import { S, bal } from "../state.js";
import { increment } from "../firebase.js";
import { emit } from "../bus.js";
import { commit, savePath } from "./db.js";
import { toast } from "../ui/toast.js";
import { t, fmtNum } from "../i18n.js";
import { requestCaptchaVerification } from "../ui/modals/captchaModal.js";
import { fetchInbox } from "./mail.js";

let depositBusy = false;
let shiftClaimBusy = false;
let dailyClaimBusy = false;

async function getAuthHeaders(includeJson = false) {
  const headers = {};
  if (includeJson) headers["Content-Type"] = "application/json";
  try {
    if (S.user && typeof S.user.getIdToken === "function") {
      const token = await S.user.getIdToken();
      if (token) headers["Authorization"] = `Bearer ${token}`;
    }
  } catch (err) {
    console.warn("[workstation] Failed to get ID token:", err);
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

function recordLocalWorkstationClaims(claimedDates = [], claimedShiftCycles = [], ts = Date.now()) {
  if (!S.save) return;
  if (!S.save.workstation || typeof S.save.workstation !== "object") {
    S.save.workstation = { claimedDailyDates: {}, claimedShiftCycles: {} };
  }
  if (!S.save.workstation.claimedDailyDates || typeof S.save.workstation.claimedDailyDates !== "object") {
    S.save.workstation.claimedDailyDates = {};
  }
  if (!S.save.workstation.claimedShiftCycles || typeof S.save.workstation.claimedShiftCycles !== "object") {
    S.save.workstation.claimedShiftCycles = {};
  }
  for (const d of claimedDates) {
    if (d) S.save.workstation.claimedDailyDates[d] = ts;
  }
  for (const c of claimedShiftCycles) {
    if (c != null) S.save.workstation.claimedShiftCycles[String(c)] = ts;
  }
}

export async function getWorkstationStatus() {
  if (!S.uid) {
    return { ok: false, _fetchError: true, error: "Not signed in" };
  }
  try {
    const params = new URLSearchParams({ uid: S.uid });
    if (S.profile?.username) params.set("name", S.profile.username);
    const claimedDates = getRecentKeys(getClaimedDailyDatesMap(), 60);
    const claimedShifts = getRecentKeys(getClaimedShiftCyclesMap(), 60);
    if (claimedDates.length > 0) params.set("claimedDates", claimedDates.join(","));
    if (claimedShifts.length > 0) params.set("claimedShifts", claimedShifts.join(","));

    const headers = await getAuthHeaders(false);
    const res = await fetch(`/api/workstation/status?${params.toString()}`, { headers });
    if (!res.ok) throw new Error("HTTP error " + res.status);
    const data = await res.json();
    return { ok: true, ...data };
  } catch (err) {
    console.warn("[workstation]", err);
    return { ok: false, _fetchError: true, error: err?.message || "network_error" };
  }
}

const INVALID_POOL_NAMES = new Set([
  "farmer",
  "fazendeiro",
  "jogador",
  "player",
  "anon",
  "visitor",
  "visitante",
  "unknown",
  "user",
  "anonymous",
  "guest",
  "sem nome",
  "semnome",
  "no name",
  "noname",
  "unnamed"
]);

function hasValidPoolPlayerName(name) {
  if (!name || typeof name !== "string") return false;
  const trimmed = name.trim().toLowerCase();
  return Boolean(trimmed) && !INVALID_POOL_NAMES.has(trimmed);
}

export async function depositWorkstationPP(amount) {
  if (depositBusy) return false;
  const amt = Math.floor(Number(amount));
  if (!S.uid || isNaN(amt) || amt <= 0) {
    toast(t("ws.errInvalidAmount"), "bad");
    return false;
  }
  const playerName = String(S.profile?.username || "").trim();
  if (!hasValidPoolPlayerName(playerName)) {
    toast(t("ws.errValidName"), "bad");
    return false;
  }
  if (bal("pp") < amt) {
    toast(t("msg.notEnough"), "bad");
    return false;
  }

  const captchaToken = await requestCaptchaVerification({
    title: t("captcha.poolDepositTitle"),
    confirmQuestion: t("captcha.poolDepositQuestion", { amount: fmtNum(amt) }),
    confirmLabel: t("captcha.poolDepositConfirmCheck")
  });
  if (!captchaToken) return false;

  depositBusy = true;

  try {
    const headers = await getAuthHeaders(true);
    const valRes = await fetch("/api/workstation/validate-deposit", {
      method: "POST",
      headers,
      body: JSON.stringify({ uid: S.uid, name: playerName, amount: amt, clientBalancePP: bal("pp"), captchaToken })
    });
    const valData = await valRes.json();
    if (!valRes.ok || !valData.allowed) {
      toast(valData?.error || t("msg.notEnough"), "bad");
      return false;
    }
    const txId = valData.txId;

    const ok = await commit({
      [savePath(S.uid, "wallet/pp")]: increment(-amt)
    });
    if (!ok) return false;

    try {
      const depHeaders = await getAuthHeaders(true);
      const res = await fetch("/api/workstation/deposit", {
        method: "POST",
        headers: depHeaders,
        body: JSON.stringify({ uid: S.uid, name: playerName, amount: amt, txId })
      });
      if (!res.ok) throw new Error("Server rejected deposit confirmation");
      const data = await res.json();
      if (S.save?.wallet) {
        S.save.wallet.pp = Math.max(0, (S.save.wallet.pp || 0) - amt);
        emit("save");
      }
      toast(t("ws.depositSuccess", { n: amt }), "good");
      emit("tutorial:joinPool", { amount: amt });
      return data;
    } catch (err) {
      console.error("[workstation deposit]", err);
      await commit({ [savePath(S.uid, "wallet/pp")]: increment(amt) });
      toast(t("msg.error"), "bad");
      return false;
    }
  } catch (err) {
    console.error("[workstation validate]", err);
    toast(t("msg.error"), "bad");
    return false;
  } finally {
    depositBusy = false;
  }
}

export async function claimWorkstationBronze() {
  if (!S.uid || shiftClaimBusy) return false;

  const captchaToken = await requestCaptchaVerification({
    title: t("captcha.poolClaimShiftTitle"),
    confirmQuestion: t("captcha.poolClaimShiftQuestion"),
    confirmLabel: t("captcha.poolClaimShiftConfirmCheck")
  });
  if (!captchaToken) return false;

  shiftClaimBusy = true;
  try {
    const headers = await getAuthHeaders(true);
    const res = await fetch("/api/workstation/claim", {
      method: "POST",
      headers,
      body: JSON.stringify({
        uid: S.uid,
        claimedShiftCycles: getClaimedShiftCyclesMap(),
        captchaToken
      })
    });
    if (!res.ok) throw new Error("Server rejected claim");
    const data = await res.json();
    const claimed = data.claimedBronze || 0;
    if (!data.allowed || claimed <= 0) {
      toast(t(data.pending ? "ws.claimInProgress" : "ws.nothingToClaim"), "bad");
      return false;
    }

    const nowTs = Date.now();
    const cycleIds = Array.isArray(data.claimedShiftCycles) ? data.claimedShiftCycles : [];
    const updates = {
      [savePath(S.uid, "wallet/bronze")]: increment(claimed)
    };
    for (const cId of cycleIds) {
      updates[savePath(S.uid, `workstation/claimedShiftCycles/${cId}`)] = nowTs;
    }

    const ok = await commit(updates);
    if (ok) {
      recordLocalWorkstationClaims([], cycleIds, nowTs);
      if (S.save?.wallet) {
        S.save.wallet.bronze = (S.save.wallet.bronze || 0) + claimed;
      }
      const confirmHeaders = await getAuthHeaders(true);
      await fetch("/api/workstation/claim-confirm", {
        method: "POST",
        headers: confirmHeaders,
        body: JSON.stringify({ uid: S.uid, claimId: data.claimId })
      }).catch(() => {});
      emit("save");
      emit("coinsReceived", { bronze: claimed });
      toast(t("ws.claimSuccess", { n: claimed }), "good");
      fetchInbox();
      return data;
    }

    const rbHeaders = await getAuthHeaders(true);
    await fetch("/api/workstation/claim-rollback", {
      method: "POST",
      headers: rbHeaders,
      body: JSON.stringify({ uid: S.uid, claimId: data.claimId })
    }).catch(() => {});
    return false;
  } catch (err) {
    console.error("[workstation claim]", err);
    toast(t("msg.error"), "bad");
    return false;
  } finally {
    shiftClaimBusy = false;
  }
}

export async function claimDailyPoolBronze() {
  if (!S.uid || dailyClaimBusy) return false;

  const captchaToken = await requestCaptchaVerification({
    title: t("captcha.poolClaimDailyTitle"),
    confirmQuestion: t("captcha.poolClaimDailyQuestion"),
    confirmLabel: t("captcha.poolClaimDailyConfirmCheck")
  });
  if (!captchaToken) return false;

  dailyClaimBusy = true;
  try {
    const headers = await getAuthHeaders(true);
    const res = await fetch("/api/workstation/daily-claim", {
      method: "POST",
      headers,
      body: JSON.stringify({
        uid: S.uid,
        claimedDailyDates: getClaimedDailyDatesMap(),
        captchaToken
      })
    });
    if (!res.ok) throw new Error("Server rejected daily claim");
    const data = await res.json();
    const claimed = data.claimedBronze || 0;
    if (!data.allowed || claimed <= 0) {
      toast(t(data.pending ? "ws.claimInProgress" : "ws.nothingToClaim"), "bad");
      return false;
    }

    const nowTs = Date.now();
    const claimedDates = Array.isArray(data.claimedDates) ? data.claimedDates : [];
    const updates = {
      [savePath(S.uid, "wallet/bronze")]: increment(claimed)
    };
    for (const dateKey of claimedDates) {
      updates[savePath(S.uid, `workstation/claimedDailyDates/${dateKey}`)] = nowTs;
    }

    const ok = await commit(updates);
    if (ok) {
      recordLocalWorkstationClaims(claimedDates, [], nowTs);
      if (S.save?.wallet) {
        S.save.wallet.bronze = (S.save.wallet.bronze || 0) + claimed;
      }
      const confirmHeaders = await getAuthHeaders(true);
      await fetch("/api/workstation/daily-claim-confirm", {
        method: "POST",
        headers: confirmHeaders,
        body: JSON.stringify({ uid: S.uid, claimId: data.claimId })
      }).catch(() => {});
      emit("save");
      emit("coinsReceived", { bronze: claimed });
      toast(t("ws.dailyClaimSuccess", { n: claimed }), "good");
      fetchInbox();
      return data;
    }

    const rbHeaders = await getAuthHeaders(true);
    await fetch("/api/workstation/daily-claim-rollback", {
      method: "POST",
      headers: rbHeaders,
      body: JSON.stringify({ uid: S.uid, claimId: data.claimId })
    }).catch(() => {});
    return false;
  } catch (err) {
    console.error("[workstation daily claim]", err);
    toast(t("msg.error"), "bad");
    return false;
  } finally {
    dailyClaimBusy = false;
  }
}
