// Chat UI controller: wires message feed, input submit, presets, and unread badges.
import { S } from "../state.js";
import { on } from "../bus.js";
import { $, colorFromString, esc } from "../utils.js";
import { sendChat } from "../systems/chat.js";

let bound = false;
let unreadCount = 0;

function updateChatBadge() {
  const dot = $("#chat-unread-dot");
  if (dot) {
    dot.hidden = unreadCount <= 0;
    dot.textContent = unreadCount > 9 ? "9+" : String(unreadCount);
  }
}

function setChatOpen(open) {
  const widget = $("#chat-widget");
  const hud = $(".hud");
  const presets = $("#chat-presets");
  if (widget) widget.classList.toggle("active", open);
  if (hud) hud.classList.toggle("chat-open", open);
  if (presets) presets.hidden = !open;
  if (open) {
    unreadCount = 0;
    updateChatBadge();
  }
}

export function initChatUI() {
  const form = $("#chat-form");
  const input = $("#chat-input");
  const list = $("#chat-messages");
  const btnChat = $("#btn-chat");
  const presetsBar = $("#chat-presets");

  if (!form || !input || !list) return;
  if (!bound) {
    bound = true;

    form.onsubmit = async (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      input.value = "";
      await sendChat(text);
      renderMessages();
      input.blur();
      setChatOpen(false);
    };

    if (presetsBar) {
      presetsBar.onclick = async (e) => {
        const btn = e.target.closest("[data-preset]");
        if (!btn) return;
        const text = btn.dataset.preset;
        if (!text) return;
        await sendChat(text);
        renderMessages();
        setChatOpen(false);
      };
    }

    if (btnChat) {
      btnChat.onpointerdown = (e) => {
        e.preventDefault();
      };
      btnChat.onclick = () => {
        const hub = btnChat.closest(".hud-hub");
        if (hub) {
          hub.classList.remove("open");
          const trigger = hub.querySelector(".hud-hub-btn");
          const menu = hub.querySelector(".hud-hub-menu");
          if (trigger) trigger.setAttribute("aria-expanded", "false");
          if (menu) menu.setAttribute("aria-hidden", "true");
        }
        const widget = $("#chat-widget");
        const nextOpen = !(widget && widget.classList.contains("active"));
        setChatOpen(nextOpen);
        if (nextOpen) {
          input.focus();
          list.scrollTop = list.scrollHeight;
        } else {
          input.blur();
        }
      };
    }

    input.onfocus = () => {
      setChatOpen(true);
    };

    input.onblur = (e) => {
      if (e.relatedTarget && form.contains(e.relatedTarget)) return;
      setTimeout(() => {
        if (document.activeElement !== input && !form.contains(document.activeElement)) {
          setChatOpen(false);
        }
      }, 120);
    };

    window.addEventListener("keydown", (e) => {
      const activeTag = document.activeElement?.tagName || "";
      const isInput = activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT";
      const hasModal = !!document.querySelector(".modal-backdrop");

      if (e.key === "Enter" && !isInput && !hasModal) {
        e.preventDefault();
        setChatOpen(true);
        input.focus();
      } else if (e.key === "Escape" && document.activeElement === input) {
        input.blur();
        setChatOpen(false);
      }
    });

    on("chat", (msg) => {
      renderMessages();
      const widget = $("#chat-widget");
      const isActive = widget && widget.classList.contains("active");
      if (!isActive && msg && msg.uid !== S.uid) {
        unreadCount++;
        updateChatBadge();
      }
    });
  }

  function renderMessages() {
    const msgs = (S.chat?.messages || []).slice(-25);
    list.innerHTML = msgs
      .map((m) => {
        const col = m.uid === S.uid ? "var(--gold)" : colorFromString(m.uid);
        return `<div class="chat-line"><b style="color: ${col};">${esc(m.name)}:</b><span>${esc(m.text)}</span></div>`;
      })
      .join("");
    list.scrollTop = list.scrollHeight;
  }

  renderMessages();
  updateChatBadge();
}
