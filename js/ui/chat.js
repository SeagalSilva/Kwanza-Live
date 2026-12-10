// Chat UI controller: quick composer, temporary session history view, presets, and unread badges.
import { S } from "../state.js";
import { on } from "../bus.js";
import { t } from "../i18n.js";
import { $, colorFromString, esc } from "../utils.js";
import { sendChat, CHAT_TTL_MS } from "../systems/chat.js";

let bound = false;
let unreadCount = 0;
let chatOpen = false;
let historyOpen = false;
let ttlTickTimer = null;

function updateChatBadge() {
  const dot = $("#chat-unread-dot");
  if (dot) {
    dot.hidden = unreadCount <= 0;
    dot.textContent = unreadCount > 9 ? "9+" : String(unreadCount);
  }
}

function getActiveMessages(nowMs = Date.now()) {
  const list = Array.isArray(S.chat?.messages) ? S.chat.messages : [];
  return list.filter((m) => {
    if (!m || typeof m !== "object") return false;
    const exp = Number(m.localExpiresAt) || ((Number(m.time) || 0) + CHAT_TTL_MS);
    return exp > nowMs;
  });
}

function formatClockTime(ms) {
  try {
    return new Date(Number(ms) || Date.now()).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit"
    });
  } catch (_) {
    return "--:--";
  }
}

function formatRemainingTtl(msg, nowMs) {
  const exp = Number(msg.localExpiresAt) || ((Number(msg.time) || 0) + CHAT_TTL_MS);
  const rem = Math.max(0, exp - nowMs);
  if (rem < 60_000) return "<1m";
  return `${Math.ceil(rem / 60_000)}m`;
}

export function initChatUI() {
  const form = $("#chat-form");
  const input = $("#chat-input");
  const list = $("#chat-messages");
  const widget = $("#chat-widget");
  const btnChat = $("#btn-chat");
  const presetsBar = $("#chat-presets");
  const historyBtn = $("#chat-history-btn");
  const historyNotice = $("#chat-history-notice");
  const historyCountEl = $("#chat-history-count");
  const closeBtn = $("#chat-close-btn");
  const miniOpenBtn = $("#chat-mini-open");
  const miniHistoryBtn = $("#chat-mini-history");
  const miniHistoryLbl = $("#chat-mini-history-lbl");

  if (!form || !input || !list) return;

  function renderMessages({ forceScroll = false } = {}) {
    const nowMs = Date.now();
    const wasNearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 36;
    const active = getActiveMessages(nowMs);

    if (historyCountEl) historyCountEl.textContent = String(active.length);
    if (miniHistoryLbl) miniHistoryLbl.textContent = String(active.length);

    if (historyOpen) {
      if (active.length === 0) {
        list.innerHTML = `<div class="chat-empty">${esc(t("chat.historyEmpty"))}</div>`;
      } else {
        list.innerHTML = active
          .map((m) => {
            const col = m.uid === S.uid ? "var(--gold)" : colorFromString(m.uid);
            const timeStr = formatClockTime(m.time);
            const ttlStr = formatRemainingTtl(m, nowMs);
            return `<div class="chat-line is-history"><span class="chat-line-time">[${esc(timeStr)}]</span><b style="color: ${col};">${esc(m.name)}:</b><span>${esc(m.text)}</span><span class="chat-line-ttl">⏳ ${esc(ttlStr)}</span></div>`;
          })
          .join("");
      }
    } else {
      const compact = active.slice(-6);
      list.innerHTML = compact
        .map((m) => {
          const col = m.uid === S.uid ? "var(--gold)" : colorFromString(m.uid);
          return `<div class="chat-line"><b style="color: ${col};">${esc(m.name)}:</b><span>${esc(m.text)}</span></div>`;
        })
        .join("");
    }

    if (forceScroll || wasNearBottom) {
      list.scrollTop = list.scrollHeight;
    }
  }

  function ensureTtlTick() {
    if (historyOpen) {
      if (!ttlTickTimer) {
        ttlTickTimer = setInterval(() => {
          if (historyOpen) renderMessages();
        }, 10_000);
      }
    } else if (ttlTickTimer) {
      clearInterval(ttlTickTimer);
      ttlTickTimer = null;
    }
  }

  function syncWidgetState({ forceScroll = false } = {}) {
    const hud = $(".hud");
    if (widget) {
      widget.classList.toggle("active", chatOpen);
      widget.classList.toggle("history-open", historyOpen);
    }
    if (hud) hud.classList.toggle("chat-open", chatOpen);
    if (presetsBar) presetsBar.hidden = !chatOpen;
    if (historyNotice) historyNotice.hidden = !historyOpen;
    if (historyBtn) {
      historyBtn.classList.toggle("is-active", historyOpen);
      historyBtn.setAttribute("aria-pressed", String(historyOpen));
    }
    if (chatOpen || historyOpen) {
      unreadCount = 0;
      updateChatBadge();
    }
    ensureTtlTick();
    renderMessages({ forceScroll });
  }

  function setChatOpen(open) {
    const next = Boolean(open);
    if (chatOpen === next) return;
    chatOpen = next;
    syncWidgetState({ forceScroll: next });
  }

  function setHistoryOpen(open) {
    const next = Boolean(open);
    if (historyOpen === next) return;
    historyOpen = next;
    syncWidgetState({ forceScroll: next });
  }

  function closeHubIfInside(el) {
    const hub = el?.closest?.(".hud-hub");
    if (!hub) return;
    hub.classList.remove("open");
    const trigger = hub.querySelector(".hud-hub-btn");
    const menu = hub.querySelector(".hud-hub-menu");
    if (trigger) trigger.setAttribute("aria-expanded", "false");
    if (menu) menu.setAttribute("aria-hidden", "true");
  }

  if (!bound) {
    bound = true;

    form.onsubmit = async (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      input.value = "";
      await sendChat(text);
      renderMessages({ forceScroll: true });
      input.blur();
      setChatOpen(false);
    };

    if (presetsBar) {
      presetsBar.onpointerdown = (e) => {
        if (e.target.closest("[data-preset], [data-preset-key]")) e.preventDefault();
      };
      presetsBar.onclick = async (e) => {
        const btn = e.target.closest("[data-preset], [data-preset-key]");
        if (!btn) return;
        const text = btn.dataset.presetKey ? t(btn.dataset.presetKey) : btn.dataset.preset;
        if (!text) return;
        await sendChat(text);
        renderMessages({ forceScroll: true });
        input.blur();
        setChatOpen(false);
      };
    }

    if (miniOpenBtn) {
      miniOpenBtn.onpointerdown = (e) => e.preventDefault();
      miniOpenBtn.onclick = () => {
        setChatOpen(true);
        input.focus();
      };
    }

    if (miniHistoryBtn) {
      miniHistoryBtn.onpointerdown = (e) => e.preventDefault();
      miniHistoryBtn.onclick = () => {
        setHistoryOpen(!historyOpen);
      };
    }

    if (historyBtn) {
      historyBtn.onpointerdown = (e) => e.preventDefault();
      historyBtn.onclick = () => {
        setHistoryOpen(!historyOpen);
      };
    }

    if (closeBtn) {
      closeBtn.onpointerdown = (e) => e.preventDefault();
      closeBtn.onclick = () => {
        input.blur();
        setChatOpen(false);
        setHistoryOpen(false);
      };
    }

    list.onclick = () => {
      if (historyOpen) return;
      const sel = window.getSelection?.()?.toString?.() || "";
      if (sel.length > 0) return;
      if (getActiveMessages().length > 0) {
        setHistoryOpen(true);
      }
    };

    if (btnChat) {
      btnChat.onpointerdown = (e) => e.preventDefault();
      btnChat.onclick = () => {
        closeHubIfInside(btnChat);
        const nextOpen = !chatOpen;
        setChatOpen(nextOpen);
        if (nextOpen) {
          input.focus();
        } else {
          input.blur();
        }
      };
    }

    input.onfocus = () => {
      setChatOpen(true);
    };

    document.addEventListener("pointerdown", (e) => {
      if (!chatOpen && !historyOpen) return;
      const target = e.target;
      if (widget && widget.contains(target)) return;
      if (target?.closest?.("#btn-chat")) return;
      if (document.activeElement === input) input.blur();
      setChatOpen(false);
      setHistoryOpen(false);
    });

    window.addEventListener("keydown", (e) => {
      const activeTag = document.activeElement?.tagName || "";
      const isInput = activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT";
      const hasModal = !!document.querySelector(".modal-backdrop");
      const inGame = document.body?.dataset?.screen === "game";

      if (e.key === "Enter" && inGame && !isInput && !hasModal) {
        e.preventDefault();
        setChatOpen(true);
        input.focus();
      } else if (e.key === "Escape" && (document.activeElement === input || chatOpen || historyOpen)) {
        input.blur();
        setChatOpen(false);
        setHistoryOpen(false);
      }
    });

    on("chat", (payload) => {
      if (payload?.reset) {
        unreadCount = 0;
        updateChatBadge();
        setChatOpen(false);
        setHistoryOpen(false);
        return;
      }
      renderMessages();
      if (!chatOpen && !historyOpen) {
        let foreignAdded = 0;
        if (Array.isArray(payload?.added)) {
          for (const m of payload.added) {
            if (m && m.uid !== S.uid) foreignAdded++;
          }
        } else if (payload?.uid && payload.uid !== S.uid) {
          foreignAdded = 1;
        }
        if (foreignAdded > 0) {
          unreadCount += foreignAdded;
          updateChatBadge();
        }
      }
    });

    on("lang", () => {
      renderMessages();
    });
  }

  syncWidgetState();
  updateChatBadge();
}
