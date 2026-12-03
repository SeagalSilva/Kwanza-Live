// Generic modal window. Only one is open at a time.
// render(body, api) is called on open and again whenever one of `events` fires.
import { on, emit } from "../bus.js";
import { esc } from "../utils.js";

let current = null;
let externalOverlayCount = 0;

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

export function closeModal(force = false) {
  if (!current) return;
  if (!current.closable && !force) return;
  const prev = current;
  current = null;
  prev.offs.forEach((off) => off());
  if (typeof prev.runCleanup === "function") {
    try { prev.runCleanup(); } catch (_) {}
  }
  prev.root.remove();
  if (typeof prev.onClose === "function") {
    try { prev.onClose(); } catch (_) {}
  }
  if (externalOverlayCount === 0) emit("modal", false);
}

/**
 * openModal({ title: () => string, icon?: string | (() => string), render(body, api), events: ['save','lang'], shouldRepaint(evt), onClose, closable })
 */
export function openModal({ title, icon = null, render, events = ["lang"], shouldRepaint = () => true, onClose = null, closable = true }) {
  closeModal(true);
  const root = document.createElement("div");
  root.className = `modal-backdrop${closable ? "" : " unclosable"}`;
  root.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true">
      <header><h2></h2><button class="x" type="button" aria-label="Close"${closable ? "" : ' style="display:none;"'}>✕</button></header>
      <div class="modal-body"></div>
    </div>`;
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
