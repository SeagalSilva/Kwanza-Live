// Generic modal window. Only one is open at a time.
// render(body, api) is called on open and again whenever one of `events` fires.
import { on, emit } from "../bus.js";
import { esc } from "../utils.js";

let current = null;
let externalOverlayCount = 0;
let lastInteractionOrigin = null;

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener(
    "pointerdown",
    (e) => {
      if (typeof e?.clientX !== "number" || typeof e?.clientY !== "number") return;
      let x = e.clientX;
      let y = e.clientY;
      const target = e.target && typeof e.target.closest === "function"
        ? e.target.closest("button, a, [role='button'], .slot, .hud-me, .hud-emote-btn")
        : null;
      if (target && typeof target.getBoundingClientRect === "function") {
        const rect = target.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          x = rect.left + rect.width * 0.5;
          y = rect.top + rect.height * 0.5;
        }
      }
      lastInteractionOrigin = { x, y, at: Date.now() };
    },
    { capture: true, passive: true }
  );
}

export function applyMacModalOrigin(modalEl) {
  if (!modalEl || !modalEl.style || typeof modalEl.style.setProperty !== "function") return;
  const vw = (typeof window !== "undefined" && window.innerWidth) ? window.innerWidth : 1024;
  const vh = (typeof window !== "undefined" && window.innerHeight) ? window.innerHeight : 768;
  const fresh = lastInteractionOrigin && Date.now() - lastInteractionOrigin.at < 900;
  const ox = fresh ? lastInteractionOrigin.x : vw * 0.5;
  const oy = fresh ? lastInteractionOrigin.y : vh - 26;
  modalEl.style.setProperty("--mac-origin-x", `${Math.round(ox - vw * 0.5)}px`);
  modalEl.style.setProperty("--mac-origin-y", `${Math.round(oy - vh * 0.5)}px`);
}

export function closeModalWithMacAnimation(backdropEl, { immediate = false, onRemoved = null } = {}) {
  if (!backdropEl) {
    if (typeof onRemoved === "function") onRemoved();
    return;
  }
  const prefersReduced = Boolean(
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
  if (immediate || prefersReduced || !backdropEl.classList || typeof setTimeout !== "function") {
    backdropEl.remove();
    if (typeof onRemoved === "function") onRemoved();
    return;
  }
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    backdropEl.remove();
    if (typeof onRemoved === "function") onRemoved();
  };
  backdropEl.classList.add("mac-closing");
  const modalEl = typeof backdropEl.querySelector === "function" ? backdropEl.querySelector(".modal") : null;
  if (modalEl && typeof modalEl.addEventListener === "function") {
    modalEl.addEventListener("animationend", finish, { once: true });
  }
  setTimeout(finish, 260);
}

export const isModalOpen = () => !!current || externalOverlayCount > 0;

export function setExternalOverlayOpen(open) {
  if (open) {
    externalOverlayCount += 1;
    emit("modal", true);
  } else {
    externalOverlayCount = Math.max(0, externalOverlayCount - 1);
    if (!current && externalOverlayCount === 0) emit("modal", false);
  }
}

export function closeModal(force = false, immediate = false) {
  if (!current) return;
  if (!current.closable && !force) return;
  const prev = current;
  current = null;
  prev.offs.forEach((off) => off());
  if (typeof prev.runCleanup === "function") {
    try { prev.runCleanup(); } catch (_) {}
  }
  closeModalWithMacAnimation(prev.root, { immediate });
  if (typeof prev.onClose === "function") {
    try { prev.onClose(); } catch (_) {}
  }
  if (externalOverlayCount === 0) emit("modal", false);
}

/**
 * openModal({ title: () => string, icon?: string | (() => string), render(body, api), events: ['save','lang'], shouldRepaint(evt), onClose, closable })
 */
export function openModal({ title, icon = null, render, events = ["lang"], shouldRepaint = () => true, onClose = null, closable = true, wide = false }) {
  closeModal(true, true);
  const root = document.createElement("div");
  root.className = `modal-backdrop${closable ? "" : " unclosable"}`;
  root.innerHTML = `
    <div class="modal${wide ? " modal-wide" : ""}" role="dialog" aria-modal="true">
      <header><h2></h2><button class="x" type="button" aria-label="Close"${closable ? "" : ' style="display:none;"'}>✕</button></header>
      <div class="modal-body"></div>
    </div>`;
  applyMacModalOrigin(root.querySelector(".modal"));
  document.getElementById("modal-root").appendChild(root);

  const h2 = root.querySelector("h2");
  const body = root.querySelector(".modal-body");
  let activeCleanup = null;
  const runCleanup = () => {
    if (typeof activeCleanup === "function") {
      try { activeCleanup(); } catch (_) {}
      activeCleanup = null;
    }
  };
  const api = {
    close: () => closeModal(true),
    repaint: () => paint(),
    onCleanup: (fn) => {
      runCleanup();
      activeCleanup = typeof fn === "function" ? fn : null;
    }
  };

  function paint() {
    runCleanup();
    const iconHtml = typeof icon === "function" ? icon() : (icon || "");
    const titleStr = String(title() ?? "");
    if (iconHtml) {
      h2.innerHTML = `<span class="modal-title-ico">${iconHtml}</span><span class="modal-title-txt"></span>`;
      h2.querySelector(".modal-title-txt").textContent = titleStr;
    } else {
      h2.textContent = titleStr;
    }
    const scroll = body.scrollTop;
    body.onclick = null;
    body.replaceChildren();
    render(body, api);
    body.scrollTop = scroll;
  }

  root.addEventListener("pointerdown", (e) => { if (closable && e.target === root) closeModal(); });
  if (closable) {
    root.querySelector(".x").onclick = () => closeModal();
  }

  const offs = events.map((evt) => on(evt, (payload) => { if (shouldRepaint(evt, payload)) paint(); }));
  current = { root, offs, onClose, closable, runCleanup };
  paint();
  emit("modal", true);
  return api;
}
