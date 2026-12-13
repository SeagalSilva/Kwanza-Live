// Browser & Device Notification System
// Requests browser notification permissions, delivers game alerts reliably across desktop & mobile via Service Worker,
// and sends periodic reminders for game entry and withdrawals.

import { S, now } from "../state.js";
import { t } from "../i18n.js";
import { emit, on } from "../bus.js";
import { toast } from "../ui/toast.js";

const NOTIF_ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Ccircle cx='32' cy='32' r='30' fill='%231b1512' stroke='%23f5c518' stroke-width='4'/%3E%3Ctext x='32' y='44' font-size='34' text-anchor='middle'%3E%F0%9F%AA%99%3C/text%3E%3C/svg%3E";
const PROMPT_DISMISS_KEY = "kwanza_notif_prompt_dismissed_at";
const LAST_BROADCAST_KEY = "kwanza_last_admin_broadcast_id";
const FRIEND_REQ_SEEN_KEY_PREFIX = "kwanza_notified_friend_reqs_";

let lastCheckedBroadcastId = null;
let latestActiveBroadcast = null;
let swRegistration = null;
let swRegisterPromise = null;
let promptTimer = null;
let promptRetryTimer = null;
let reminderTimer = null;
let hiddenReminderTimer = null;
let visibilityHandler = null;
let swMessageHandler = null;
let tutorialUnsub = null;
let promptDismissedInMemory = false;
const notifiedFriendReqByUid = new Map();
const toastedFriendReqKeys = new Set();

try {
  if (typeof globalThis.localStorage !== "undefined") {
    lastCheckedBroadcastId = globalThis.localStorage.getItem(LAST_BROADCAST_KEY) || null;
  }
} catch (_) {}

export function isNotificationSupported() {
  return typeof window !== "undefined" && "Notification" in window;
}

export function getNotificationPermission() {
  if (!isNotificationSupported()) return "unsupported";
  return Notification.permission; // "default" | "granted" | "denied"
}

export function hasServiceWorkerSupport() {
  return typeof globalThis.navigator !== "undefined" && Boolean(globalThis.navigator?.serviceWorker);
}

export async function ensureServiceWorkerRegistered() {
  if (!hasServiceWorkerSupport()) return null;
  if (swRegistration) return swRegistration;
  if (swRegisterPromise) return swRegisterPromise;

  const sw = globalThis.navigator.serviceWorker;
  swRegisterPromise = (async () => {
    try {
      let reg = null;
      if (typeof sw.register === "function") {
        reg = await sw.register("/sw.js", { scope: "/" });
      } else if (typeof sw.getRegistration === "function") {
        reg = await sw.getRegistration("/");
      }
      if (!reg && sw.ready) {
        reg = await sw.ready;
      }
      if (reg) swRegistration = reg;
      return reg || null;
    } catch (_) {
      try {
        if (sw.ready) {
          const readyReg = await sw.ready;
          if (readyReg) swRegistration = readyReg;
          return readyReg || null;
        }
      } catch (_) {}
      return null;
    } finally {
      swRegisterPromise = null;
    }
  })();

  return swRegisterPromise;
}

function showViaServiceWorker(reg, title, opts) {
  if (!reg || typeof reg.showNotification !== "function") return false;
  try {
    const p = reg.showNotification(title, opts);
    if (p && typeof p.catch === "function") {
      p.catch(() => {
        // Retry without data-URI icon/badge in case mobile/OS notification center rejects SVG data URIs
        const fallbackOpts = {
          body: opts.body || "",
          tag: opts.tag || "kwanza-alert",
          renotify: Boolean(opts.renotify),
          data: opts.data || { url: "/" }
        };
        return reg.showNotification(title, fallbackOpts).catch(() => {});
      });
    }
    return true;
  } catch (_) {
    try {
      const fallbackOpts = {
        body: opts.body || "",
        tag: opts.tag || "kwanza-alert",
        renotify: Boolean(opts.renotify),
        data: opts.data || { url: "/" }
      };
      const p2 = reg.showNotification(title, fallbackOpts);
      if (p2 && typeof p2.catch === "function") p2.catch(() => {});
      return true;
    } catch (_) {
      return false;
    }
  }
}

export function dismissPermissionPrompt() {
  promptDismissedInMemory = true;
  try {
    if (typeof globalThis.localStorage !== "undefined") {
      globalThis.localStorage.setItem(PROMPT_DISMISS_KEY, String(Date.now()));
    }
  } catch (_) {}
  const el = typeof document !== "undefined" ? document.getElementById("notif-prompt-banner") : null;
  if (el) el.remove();
}

export async function requestNotificationPermission() {
  if (!isNotificationSupported()) {
    toast(t("notif.unsupported"), "bad");
    return "unsupported";
  }
  try {
    const perm = await Notification.requestPermission();
    const banner = typeof document !== "undefined" ? document.getElementById("notif-prompt-banner") : null;
    if (banner) banner.remove();

    if (perm === "granted") {
      if (hasServiceWorkerSupport()) {
        await Promise.race([
          ensureServiceWorkerRegistered(),
          new Promise((resolve) => setTimeout(() => resolve(null), 900))
        ]);
      }
      toast(t("notif.grantedToast"), "good", 4000);
      showBrowserNotification(t("notif.welcomeTitle"), {
        body: t("notif.welcomeBody"),
        tag: "kwanza-welcome"
      });
      if (S.social && Array.isArray(S.social.friendReqIn) && S.social.friendReqIn.length > 0) {
        checkAndTriggerFriendRequestNotifications(S.social, { skipToast: true });
      }
    } else if (perm === "denied") {
      toast(t("notif.deniedToast"), "bad", 4000);
    }
    emit("notifications:changed", perm);
    return perm;
  } catch (_) {
    toast(t("notif.errorToast"), "bad");
    return "error";
  }
}

function handleNotificationClickPayload(data, onClickFn) {
  if (typeof onClickFn === "function") {
    try { onClickFn(data); } catch (_) {}
  }
  emit("notifications:clicked", data || {});
  if (data?.action === "open-friends") {
    emit("notifications:openFriends", data);
  }
}

export function showBrowserNotification(title, options = {}) {
  if (!isNotificationSupported() || Notification.permission !== "granted") return null;

  const { onClick, ...rawOpts } = options || {};
  const opts = {
    icon: NOTIF_ICON,
    badge: NOTIF_ICON,
    renotify: Boolean(rawOpts.tag || "kwanza-alert"),
    data: { url: "/" },
    ...rawOpts
  };

  // Prefer ServiceWorkerRegistration.showNotification when registered (required on Android Chrome & keeps PWA/background alerts working)
  if (swRegistration && showViaServiceWorker(swRegistration, title, opts)) {
    return { via: "sw", registration: swRegistration };
  }

  try {
    const notif = new Notification(title, opts);
    notif.onclick = () => {
      try { window.focus(); } catch (_) {}
      try { notif.close(); } catch (_) {}
      handleNotificationClickPayload(opts.data, onClick);
    };
    return notif;
  } catch (err) {
    // Fallback for browsers where `new Notification()` is forbidden (e.g. Android Chrome Illegal constructor)
    if (hasServiceWorkerSupport()) {
      ensureServiceWorkerRegistered()
        .then((reg) => {
          if (reg && showViaServiceWorker(reg, title, opts)) return;
          return globalThis.navigator.serviceWorker.ready?.then((readyReg) => {
            if (readyReg) showViaServiceWorker(readyReg, title, opts);
          });
        })
        .catch(() => {});
      return { via: "sw-pending" };
    }
    console.warn("[Notifications] Failed to show browser notification:", err);
    return null;
  }
}

function loadSeenFriendRequests(uid) {
  if (notifiedFriendReqByUid.has(uid)) {
    return notifiedFriendReqByUid.get(uid);
  }
  const map = new Map();
  try {
    if (typeof globalThis.localStorage !== "undefined") {
      const raw = globalThis.localStorage.getItem(`${FRIEND_REQ_SEEN_KEY_PREFIX}${uid}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          for (const [k, v] of Object.entries(parsed)) {
            if (k) map.set(k, Number(v) || 0);
          }
        }
      }
    }
  } catch (_) {}
  notifiedFriendReqByUid.set(uid, map);
  return map;
}

function saveSeenFriendRequests(uid, map) {
  notifiedFriendReqByUid.set(uid, map);
  try {
    if (typeof globalThis.localStorage !== "undefined") {
      const obj = {};
      for (const [k, v] of map.entries()) {
        obj[k] = v;
      }
      globalThis.localStorage.setItem(`${FRIEND_REQ_SEEN_KEY_PREFIX}${uid}`, JSON.stringify(obj));
    }
  } catch (_) {}
}

export function checkAndTriggerFriendRequestNotifications(social, { skipToast = false } = {}) {
  if (!social || !Array.isArray(social.friendReqIn)) return false;
  if (S.uid && social.uid && String(social.uid) !== String(S.uid)) return false;

  const uid = String(social.uid || S.uid || "anon");
  const seenMap = loadSeenFriendRequests(uid);
  const incoming = social.friendReqIn
    .map((req) => ({
      uid: String(req?.fromUid || req?.uid || "").trim(),
      name: String(req?.fromName || req?.name || "Jogador").trim() || "Jogador",
      at: Number(req?.at) || 0
    }))
    .filter((req) => Boolean(req.uid));

  const currentUids = new Set(incoming.map((r) => r.uid));
  let pruned = false;
  for (const prevUid of Array.from(seenMap.keys())) {
    if (!currentUids.has(prevUid)) {
      seenMap.delete(prevUid);
      pruned = true;
    }
  }
  if (pruned) saveSeenFriendRequests(uid, seenMap);

  const unseen = incoming.filter((r) => {
    if (!seenMap.has(r.uid)) return true;
    const prevAt = seenMap.get(r.uid);
    return r.at > 0 && prevAt !== r.at;
  });
  if (unseen.length === 0) return false;

  const title = t("notif.friendReqTitle");
  const body = unseen.length === 1
    ? t("notif.friendReqBody", { name: unseen[0].name })
    : t("notif.friendReqMultiBody", {
      n: unseen.length,
      names: unseen.slice(0, 3).map((r) => r.name).join(", ")
    });

  if (typeof document !== "undefined" && !skipToast) {
    const freshToToast = unseen.filter((r) => !toastedFriendReqKeys.has(`${uid}:${r.uid}:${r.at}`));
    if (freshToToast.length > 0) {
      for (const r of freshToToast) toastedFriendReqKeys.add(`${uid}:${r.uid}:${r.at}`);
      const toastBody = freshToToast.length === 1
        ? t("notif.friendReqBody", { name: freshToToast[0].name })
        : t("notif.friendReqMultiBody", {
          n: freshToToast.length,
          names: freshToToast.slice(0, 3).map((r) => r.name).join(", ")
        });
      toast(`🤝 ${toastBody}`, "gold", 5000);
    }
  }

  if (getNotificationPermission() !== "granted") {
    return false;
  }

  const tag = unseen.length === 1 ? `friend-request-${unseen[0].uid}` : "friend-request-batch";
  const shown = showBrowserNotification(title, {
    body,
    tag,
    renotify: true,
    data: { url: "/?open=friends", action: "open-friends" }
  });
  if (!shown) return false;

  for (const r of unseen) {
    seenMap.set(r.uid, r.at || 1);
  }
  saveSeenFriendRequests(uid, seenMap);
  emit("notifications:friendRequest", unseen);
  return true;
}

export function maybeShowNotificationPromptBanner() {
  if (typeof document === "undefined" || !isNotificationSupported()) return false;
  if (Notification.permission !== "default") return false;
  if (promptDismissedInMemory || S._tutorialActive) return false;
  if (document.getElementById("notif-prompt-banner")) return true;

  try {
    if (typeof globalThis.localStorage !== "undefined") {
      const dismissedAt = Number(globalThis.localStorage.getItem(PROMPT_DISMISS_KEY) || 0);
      if (dismissedAt > 0 && Date.now() - dismissedAt < 86_400_000) {
        return false;
      }
    }
  } catch (_) {}

  const banner = document.createElement("div");
  banner.id = "notif-prompt-banner";
  banner.style.cssText = [
    "position:fixed",
    "left:50%",
    "bottom:74px",
    "transform:translateX(-50%)",
    "z-index:55",
    "background:rgba(24,18,14,0.96)",
    "border:1px solid rgba(245,197,24,0.55)",
    "border-radius:14px",
    "padding:10px 14px",
    "box-shadow:0 10px 28px rgba(0,0,0,0.45)",
    "display:flex",
    "align-items:center",
    "gap:10px",
    "max-width:min(92vw,440px)",
    "color:#f6efe6",
    "font-size:12px"
  ].join(";");

  const textWrap = document.createElement("div");
  textWrap.style.cssText = "flex:1;min-width:0;line-height:1.35;";
  const titleEl = document.createElement("div");
  titleEl.style.cssText = "font-weight:700;color:#f5c518;margin-bottom:2px;";
  titleEl.textContent = `🔔 ${t("notif.cardTitle")}`;
  const descEl = document.createElement("div");
  descEl.style.cssText = "color:#d5c8b8;font-size:11px;";
  descEl.textContent = t("notif.promptShort");
  textWrap.appendChild(titleEl);
  textWrap.appendChild(descEl);

  const allowBtn = document.createElement("button");
  allowBtn.type = "button";
  allowBtn.className = "btn gold small";
  allowBtn.textContent = t("notif.allowBtn");
  allowBtn.onclick = () => { requestNotificationPermission(); };

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "btn alt small";
  closeBtn.setAttribute("aria-label", t("close"));
  closeBtn.textContent = "✕";
  closeBtn.onclick = () => { dismissPermissionPrompt(); };

  banner.appendChild(textWrap);
  banner.appendChild(allowBtn);
  banner.appendChild(closeBtn);
  document.body?.appendChild(banner);
  return true;
}

export function pickPlayerReminderPayload() {
  const gold = Number(S.save?.currencies?.gold ?? S.save?.wallet?.gold ?? 0) || 0;
  const preferWithdraw = gold >= 1 ? Math.random() < 0.68 : Math.random() < 0.45;
  if (preferWithdraw) {
    return {
      kind: "withdraw",
      title: t("notif.reminderWithdrawTitle"),
      body: t("notif.reminderWithdrawBody"),
      tag: "wallet-reminder"
    };
  }
  return {
    kind: "entry",
    title: t("notif.reminderEntryTitle"),
    body: t("notif.reminderEntryBody"),
    tag: "game-reminder"
  };
}

export function getLatestActiveBroadcast() {
  if (!latestActiveBroadcast || !latestActiveBroadcast.id) return null;
  const triggeredAt = Number(latestActiveBroadcast.triggeredAt) || 0;
  const ageMs = now() - triggeredAt;
  if (triggeredAt > 0 && ageMs < 600_000 && ageMs > -120_000) {
    return latestActiveBroadcast;
  }
  return null;
}

export function checkAndTriggerBroadcast(govState) {
  const b = govState?.adminBroadcast || (govState?.id && govState?.message ? govState : null);
  if (!b || !b.id) return false;
  if (b.id === lastCheckedBroadcastId) return false;

  lastCheckedBroadcastId = b.id;
  latestActiveBroadcast = b;
  try {
    if (typeof globalThis.localStorage !== "undefined") {
      globalThis.localStorage.setItem(LAST_BROADCAST_KEY, String(b.id));
    }
  } catch (_) {}

  // Deliver if triggered within the last 10 minutes (using server-offset time to avoid device clock skew)
  const triggeredAt = Number(b.triggeredAt) || 0;
  const ageMs = now() - triggeredAt;
  if (triggeredAt > 0 && ageMs < 600_000 && ageMs > -120_000) {
    const title = b.title || t("notif.adminAlertTitle");
    const body = b.message || t("notif.adminAlertBody");
    if (typeof document !== "undefined") {
      toast(`🔔 ${title}: ${body}`, "gold", 6500);
    }
    showBrowserNotification(title, {
      body,
      tag: "game-notice",
      renotify: true
    });
    emit("notifications:broadcast", b);
    return true;
  }
  return false;
}

export function stopClientNotifications() {
  if (promptTimer) {
    clearTimeout(promptTimer);
    promptTimer = null;
  }
  if (promptRetryTimer) {
    clearTimeout(promptRetryTimer);
    promptRetryTimer = null;
  }
  if (reminderTimer) {
    clearInterval(reminderTimer);
    reminderTimer = null;
  }
  if (hiddenReminderTimer) {
    clearTimeout(hiddenReminderTimer);
    hiddenReminderTimer = null;
  }
  if (visibilityHandler && typeof document !== "undefined") {
    document.removeEventListener("visibilitychange", visibilityHandler);
    visibilityHandler = null;
  }
  if (swMessageHandler && hasServiceWorkerSupport() && typeof globalThis.navigator.serviceWorker.removeEventListener === "function") {
    globalThis.navigator.serviceWorker.removeEventListener("message", swMessageHandler);
    swMessageHandler = null;
  }
  if (typeof tutorialUnsub === "function") {
    try { tutorialUnsub(); } catch (_) {}
    tutorialUnsub = null;
  }
  const banner = typeof document !== "undefined" ? document.getElementById("notif-prompt-banner") : null;
  if (banner) banner.remove();
}

export function initClientNotifications() {
  stopClientNotifications();
  if (!isNotificationSupported()) return;

  // Register Service Worker proactively so mobile & desktop devices are ready before notifications arrive
  ensureServiceWorkerRegistered().catch(() => {});

  if (hasServiceWorkerSupport() && typeof globalThis.navigator.serviceWorker.addEventListener === "function") {
    swMessageHandler = (event) => {
      if (event?.data?.type === "NOTIFICATION_CLICK") {
        handleNotificationClickPayload(event.data.data || {});
      }
    };
    globalThis.navigator.serviceWorker.addEventListener("message", swMessageHandler);
  }

  // Gently invite player to grant notification permission shortly after entering game
  promptTimer = setTimeout(() => {
    promptTimer = null;
    if (S.uid) maybeShowNotificationPromptBanner();
  }, 2400);
  if (typeof promptTimer.unref === "function") promptTimer.unref();

  // If onboarding tutorial was active at 2.4s, re-try permission prompt right after tutorial ends
  tutorialUnsub = on("tutorial:activeChanged", (active) => {
    if (!active && S.uid) {
      if (promptRetryTimer) clearTimeout(promptRetryTimer);
      promptRetryTimer = setTimeout(() => {
        promptRetryTimer = null;
        if (S.uid) maybeShowNotificationPromptBanner();
      }, 800);
      if (typeof promptRetryTimer.unref === "function") promptRetryTimer.unref();
    }
  });

  if (typeof document !== "undefined") {
    visibilityHandler = () => {
      if (hiddenReminderTimer) {
        clearTimeout(hiddenReminderTimer);
        hiddenReminderTimer = null;
      }
      if (document.hidden && getNotificationPermission() === "granted") {
        // Send a gentle reminder 12 minutes after player leaves/minimizes tab
        hiddenReminderTimer = setTimeout(() => {
          hiddenReminderTimer = null;
          if (typeof document !== "undefined" && document.hidden && getNotificationPermission() === "granted") {
            const payload = pickPlayerReminderPayload();
            showBrowserNotification(payload.title, {
              body: payload.body,
              tag: payload.tag
            });
          }
        }, 720_000);
        if (typeof hiddenReminderTimer.unref === "function") hiddenReminderTimer.unref();
      }
    };
    document.addEventListener("visibilitychange", visibilityHandler);
  }

  reminderTimer = setInterval(() => {
    if (getNotificationPermission() !== "granted") return;
    if (typeof document !== "undefined" && document.hidden) {
      const payload = pickPlayerReminderPayload();
      showBrowserNotification(payload.title, {
        body: payload.body,
        tag: payload.tag
      });
    }
  }, 1_800_000);
  if (typeof reminderTimer.unref === "function") reminderTimer.unref();
}

export function __resetNotificationsForTests() {
  lastCheckedBroadcastId = null;
  latestActiveBroadcast = null;
  swRegistration = null;
  swRegisterPromise = null;
  promptDismissedInMemory = false;
  notifiedFriendReqByUid.clear();
  toastedFriendReqKeys.clear();
  stopClientNotifications();
}
