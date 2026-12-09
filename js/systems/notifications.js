// Browser and Admin Push Notification System
// Requests browser notification permissions, handles admin broadcasts, and sends periodic reminders for game entry and withdrawals.

import { S } from "../state.js";
import { t } from "../i18n.js";
import { emit } from "../bus.js";
import { toast } from "../ui/toast.js";

const NOTIF_ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Ccircle cx='32' cy='32' r='30' fill='%231b1512' stroke='%23f5c518' stroke-width='4'/%3E%3Ctext x='32' y='44' font-size='34' text-anchor='middle'%3E%F0%9F%AA%99%3C/text%3E%3C/svg%3E";
const PROMPT_DISMISS_KEY = "kwanza_notif_prompt_dismissed_at";
const LAST_BROADCAST_KEY = "kwanza_last_admin_broadcast_id";

let lastCheckedBroadcastId = null;
let reminderTimer = null;
let hiddenReminderTimer = null;
let visibilityHandler = null;
let promptDismissedInMemory = false;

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
      toast(t("notif.grantedToast"), "good", 4000);
      showBrowserNotification(t("notif.welcomeTitle"), {
        body: t("notif.welcomeBody"),
        tag: "kwanza-welcome"
      });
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

export function showBrowserNotification(title, options = {}) {
  if (!isNotificationSupported() || Notification.permission !== "granted") return null;
  try {
    const notif = new Notification(title, {
      icon: NOTIF_ICON,
      badge: NOTIF_ICON,
      ...options
    });
    notif.onclick = () => {
      try { window.focus(); } catch (_) {}
      try { notif.close(); } catch (_) {}
    };
    return notif;
  } catch (err) {
    console.warn("[Notifications] Failed to show browser notification:", err);
    return null;
  }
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

export function checkAndTriggerBroadcast(govState) {
  if (!govState || !govState.adminBroadcast) return false;
  const b = govState.adminBroadcast;
  if (!b.id || b.id === lastCheckedBroadcastId) return false;

  lastCheckedBroadcastId = b.id;
  try {
    if (typeof globalThis.localStorage !== "undefined") {
      globalThis.localStorage.setItem(LAST_BROADCAST_KEY, String(b.id));
    }
  } catch (_) {}

  // Deliver if triggered within the last 10 minutes
  if (Date.now() - (Number(b.triggeredAt) || 0) < 600_000) {
    const title = b.title || t("notif.adminAlertTitle");
    const body = b.message || t("notif.adminAlertBody");
    if (typeof document !== "undefined") {
      toast(`📢 ${title}: ${body}`, "gold", 6500);
    }
    showBrowserNotification(title, {
      body,
      tag: "admin-broadcast"
    });
    return true;
  }
  return false;
}

export function stopClientNotifications() {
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
  const banner = typeof document !== "undefined" ? document.getElementById("notif-prompt-banner") : null;
  if (banner) banner.remove();
}

export function initClientNotifications() {
  stopClientNotifications();
  if (!isNotificationSupported()) return;

  // Gently invite player to grant notification permission shortly after entering game
  setTimeout(() => {
    if (S.uid) maybeShowNotificationPromptBanner();
  }, 2400);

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
  promptDismissedInMemory = false;
  stopClientNotifications();
}
